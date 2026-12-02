import Vue from 'vue';
import { mount } from '@vue/test-utils';
import { ref } from '@/composables/vue';
import { useSessionControlEvents } from '@/composables/useSessionControlEvents';
import { BackendCustomEventName } from '@/constants/protocol';
import { sessionApi } from '@/api';

jest.mock('@/api', () => ({
  sessionApi: {
    streamEvents: jest.fn(),
  },
}));

function createStream() {
  let waiters = [];
  let closed = false;
  const batches = [];
  const notify = () => {
    waiters.forEach((resolve) => resolve());
    waiters = [];
  };
  return {
    push(batch) {
      batches.push(batch);
      notify();
    },
    close() {
      closed = true;
      notify();
    },
    async *[Symbol.asyncIterator]() {
      while (!closed) {
        if (batches.length === 0) {
          await new Promise((resolve) => waiters.push(resolve));
          continue;
        }
        yield batches.shift();
      }
    },
  };
}

async function flush() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await Vue.nextTick();
}

function mountControl(agentId, sessionId, handlers) {
  const Host = {
    setup() {
      useSessionControlEvents(agentId, sessionId, handlers);
      return () => null;
    },
  };
  return mount(Host);
}

describe('useSessionControlEvents', () => {
  let streams;

  beforeEach(() => {
    streams = [];
    sessionApi.streamEvents.mockImplementation((sessionId, agentId, signal) => {
      const stream = createStream();
      streams.push({ sessionId, agentId, signal, stream });
      signal.addEventListener('abort', () => stream.close());
      return stream;
    });
  });

  it('订阅给定会话，只分发团队/会话通知', async () => {
    const onTeamUpdated = jest.fn();
    const onSessionUpdated = jest.fn();
    const wrapper = mountControl(ref('agent-a'), ref('session-b'), { onTeamUpdated, onSessionUpdated });
    await flush();

    expect(sessionApi.streamEvents).toHaveBeenCalledWith('session-b', 'agent-a', expect.any(AbortSignal));

    streams[0].stream.push([
      { type: 'CUSTOM', name: BackendCustomEventName.TEAM_UPDATED },
      { type: 'CUSTOM', name: 'unknown_event' },
      { type: 'CUSTOM', name: BackendCustomEventName.SESSION_UPDATED },
      { type: 'REPLY_START' },
    ]);
    await flush();

    expect(onTeamUpdated).toHaveBeenCalledTimes(1);
    expect(onSessionUpdated).toHaveBeenCalledTimes(1);

    wrapper.destroy();
    expect(streams[0].signal.aborted).toBe(true);
  });

  it('会话 id 清空时中止订阅', async () => {
    const sessionId = ref('session-b');
    const wrapper = mountControl(ref('agent-a'), sessionId, {});
    await flush();

    expect(streams).toHaveLength(1);
    sessionId.value = null;
    await flush();

    expect(streams[0].signal.aborted).toBe(true);
    expect(streams).toHaveLength(1);

    wrapper.destroy();
  });

  it('没有会话 id 时不发起订阅', async () => {
    const wrapper = mountControl(ref('agent-a'), ref(null), {});
    await flush();
    expect(sessionApi.streamEvents).not.toHaveBeenCalled();
    wrapper.destroy();
  });
});
