<template>
  <div
    :class="cn('tw-h-full tw-w-full tw-relative as-echarts-block', className)"
    ref="rootEl"
    :style="{ height: resolvedHeight }"
  >
    <div
      v-show="!isPrint"
      ref="el"
      class="tw-h-full tw-w-full tw-overflow-hidden"
    ></div>
    <img
      v-if="isPrint && img"
      class="tw-h-full tw-w-full tw-z-10 tw-top-0 tw-left-0"
      :src="img"
    />
  </div>
</template>

<script>
import * as echarts from 'echarts';
import { fitPixelLayouts, resolveChartHeight } from './layout';
import { toChartDataUrl } from './image';
import {
  defineComponent,
  ref,
  computed,
  onMounted,
  onBeforeUnmount,
  watch,
  getCurrentInstance,
} from '@/composables/vue';
import { usePrintEvents } from '@/composables/usePrintEvents';
import { cn } from '@/lib/utils';

/** 默认 toolbox：仅保留 PNG 导出；每次返回新对象，避免多实例共享被 ECharts 内部改写 */
const createDefaultToolbox = () => ({
  show: true,
  right: 8,
  top: 8,
  feature: {
    saveAsImage: {
      show: true,
      title: '保存为图片',
      type: 'png',
      pixelRatio: 2,
      backgroundColor: '#fff',
      excludeComponents: ['toolbox'],
    },
  },
});

export default defineComponent({
  name: 'VChart',
  props: {
    /** ECharts option 配置 */
    option: { type: Object, required: true },
    /** 主题：'light' | 'dark' | 自定义主题对象，变更时会重建实例 */
    theme: { type: [String, Object], default: undefined },
    /** echarts.init 初始化参数（renderer、devicePixelRatio 等），变更时会重建实例 */
    initOptions: { type: Object, default: undefined },
    /** setOption 更新参数（notMerge、lazyUpdate、replaceMerge 等） */
    updateOptions: { type: Object, default: () => ({}) },
    /** 图表分组，用于多图表联动（connect） */
    group: { type: String, default: undefined },
    /** 是否显示 ECharts 内置 loading 动画 */
    loading: { type: Boolean, default: false },
    /** 容器尺寸变化时是否自动 resize */
    autoResize: { type: Boolean, default: true },
    /** 容器高度；传 'auto' 时按实际容器宽度缩放固定像素布局并推导高度 */
    height: { type: String, default: 'auto' },
    className: { type: String, default: '' },
  },
  setup(props, { emit }) {
    const el = ref(null);
    const rootEl = ref(null);
    const containerWidth = ref(0);
    const isAutoHeight = computed(() => props.height === 'auto');
    const displayOption = computed(() =>
      isAutoHeight.value ? fitPixelLayouts(props.option, containerWidth.value || undefined) : props.option,
    );
    const resolvedHeight = computed(() =>
      isAutoHeight.value ? resolveChartHeight(displayOption.value) : props.height,
    );
    const instance = getCurrentInstance();

    // ECharts 实例不参与响应式，避免深度代理带来的性能问题
    let chart = null;
    let resizeObserver = null;
    let resizeFrame = 0;

    /** 未显式指定 toolbox 时注入默认工具栏，提供 PNG 导出 */
    const withDefaultToolbox = (option) => {
      if (!option || option.toolbox !== undefined) return option;
      return { ...option, toolbox: createDefaultToolbox() };
    };

    /** 将父级 $listeners 转发为 ECharts 事件（如 click、mouseover），查找当前监听器，父级更新处理器无需重新绑定 */
    const bindEchartsEvents = () => {
      const listeners = instance.proxy.$listeners || {};
      Object.keys(listeners).forEach((eventName) => {
        chart.on(eventName, (params) => {
          const handler = (instance.proxy.$listeners || {})[eventName];
          if (handler) handler(params);
        });
      });
    };

    const initChart = () => {
      if (!el.value) return;
      chart = echarts.init(el.value, props.theme, { renderer: 'canvas', ...props.initOptions });
      chart.setOption(withDefaultToolbox(displayOption.value), { ...props.updateOptions });
      if (props.group) chart.group = props.group;
      if (props.loading) chart.showLoading();
      bindEchartsEvents();
      emit('ready', chart);
    };

    const disposeChart = () => {
      if (!chart) return;
      chart.dispose();
      chart = null;
    };

    const scheduleResize = () => {
      if (resizeFrame) cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = 0;
        // 容器不可见（宽高为 0）时跳过，尺寸恢复后观察器会再次触发
        if (chart && el.value && el.value.clientWidth > 0 && el.value.clientHeight > 0) {
          chart.resize();
        }
      });
    };

    const isPrint = ref(false);
    const img = ref(null);

    usePrintEvents({
      beforePrint: () => {
        isPrint.value = true;
      },
      afterPrint: () => {
        isPrint.value = false;
      },
    });

    watch(isPrint, (bool) => {
      img.value = bool ? toChartDataUrl(chart, {}) : '';
    });

    onMounted(() => {
      if (rootEl.value?.clientWidth > 0) containerWidth.value = rootEl.value.clientWidth;
      requestAnimationFrame(() => {
        initChart();
        if (props.autoResize && typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver(() => {
            const w = rootEl.value?.clientWidth || 0;
            if (w > 0 && w !== containerWidth.value) containerWidth.value = w;
            scheduleResize();
          });
          if (rootEl.value) resizeObserver.observe(rootEl.value);
        }
      });
    });

    onBeforeUnmount(() => {
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      if (resizeFrame) {
        cancelAnimationFrame(resizeFrame);
        resizeFrame = 0;
      }
      disposeChart();
    });

    watch(displayOption, (option) => {
      if (chart && option) chart.setOption(withDefaultToolbox(option), { ...props.updateOptions });
    });

    watch(
      () => [props.theme, props.initOptions],
      () => {
        disposeChart();
        initChart();
      },
    );

    watch(
      () => props.group,
      (group) => {
        if (chart) chart.group = group;
      },
    );

    watch(
      () => props.loading,
      (loading) => {
        if (!chart) return;
        if (loading) {
          chart.showLoading();
        } else {
          chart.hideLoading();
        }
      },
    );

    return { el, rootEl, resolvedHeight, isPrint, img, cn, getChart: () => chart };
  },
});
</script>
