<template>
  <div class="tw-relative tw-min-h-0 tw-flex-1">
    <Scrollbar
      ref="scrollerRef"
      class="tw-h-full tw-w-full tw-overflow-x-hidden"
      :wrap-class="wrapClass"
      :view-class="viewClass"
    >
      <slot />
    </Scrollbar>
    <!-- 用户上翻阅读历史时才出现的浮层按钮组：「回到顶部」「回到底部」并排展示 -->
    <div
      v-if="showScrollButtons && (showScrollButton || showTopButton)"
      class="tw-absolute tw-bottom-4 tw-left-1/2 tw-flex tw--translate-x-1/2 tw-gap-2"
    >
      <el-button
        v-if="showTopButton"
        type="default"
        size="mini"
        circle
        title="回到顶部"
        @click="scrollToTop"
      >
        <Icon
          icon="lucide:chevrons-up"
          class="tw-h-4 tw-w-4"
        />
      </el-button>
      <el-button
        v-if="showScrollButton"
        type="default"
        size="mini"
        circle
        title="回到底部"
        @click="scrollToBottom"
      >
        <Icon
          icon="lucide:chevrons-down"
          class="tw-h-4 tw-w-4"
        />
      </el-button>
    </div>
  </div>
</template>

<script>
import { defineComponent, ref, onMounted, onUnmounted } from '@/composables/vue';
import Icon from '@/components/ui/Icon';
import Scrollbar from '@/components/ui/Scrollbar.vue';

/**
 * MessageScroller —— 聊天消息区的自动滚动容器。
 *
 * 职责：在消息内容持续变化时，把视口「钉」在最底部，同时不打断用户向上翻看历史。
 *
 * 两类行为：
 *  1) 自动滚底：内容变化时，若用户未主动上翻，则滚到最底（尊重 autoScroll 开关）。
 *  2) 手动回底/回顶：用户上翻后出现「回到底部」「回到顶部」浮层按钮，点击立即跳转（可由 showScrollButtons 关闭）。
 *
 * 两个触发源（覆盖不同层的「内容变多」）：
 *  - MutationObserver → 消息增删与同一消息内部内容增长（流式 token、tool_call 块追加等）
 *  - ResizeObserver   → 容器尺寸变化（底部卡片推挤等）
 */
export default defineComponent({
  name: 'MessageScroller',
  components: { Icon, Scrollbar },
  props: {
    /** 是否开启自动滚动；关闭后仅在用户点击按钮时回到底部 */
    autoScroll: { type: Boolean, default: true },
    /** 是否展示「回到顶部」「回到底部」浮层按钮；嵌套的小滚动区可关闭 */
    showScrollButtons: { type: Boolean, default: true },
    /** 内容容器的排版类名；嵌在其它容器里（如工具卡片）时可换成更紧凑的间距 */
    viewClass: { type: String, default: 'tw-flex tw-min-h-full tw-flex-col tw-gap-6 tw-p-4' },
    /** 滚动容器的类名；嵌在高度自适应的容器里时可在此加 max-h 让滚动区封顶 */
    wrapClass: { type: String, default: 'tw-overflow-x-hidden' },
  },
  setup(props) {
    // 模板 ref，指向 el-scrollbar 组件实例（通过它拿到内部的 wrap / view 元素）
    const scrollerRef = ref(null);
    // 控制「回到底部」按钮显隐
    const showScrollButton = ref(false);
    // 控制「回到顶部」按钮显隐：仅在上翻阅读（userScrolledUp）且未到达顶部时出现
    const showTopButton = ref(false);

    // 用户是否主动上翻：true 时内容增长不强制拉底，避免打断历史阅读。
    // 只按「scrollTop 变小」判定（见 onScroll），不能用「离底部超过阈值」判定：
    // 流式时内容增长会跑到滚动写入前面，阈值判定会把程序滚底误判成用户上翻，
    let userScrolledUp = false;
    // 上一次的 scrollTop，用于在 onScroll 里判断滚动方向
    let lastScrollTop = 0;
    // 缓存 el-scrollbar 内部的滚动容器（真正产生 scroll 事件的元素）：
    // 滚动监听与尺寸监听都挂在此元素上
    let wrapEl = null;
    // el-scrollbar 内部的内容容器：观察其子树变化以捕获内容增长
    let viewEl = null;
    // 观察容器尺寸变化（wrap）
    let resizeObserver = null;
    // 观察内容子树变化（view）
    let mutationObserver = null;

    // 是否已滚动到「接近顶部」（阈值 80px，与 isNearBottom 保持一致）
    function isNearTop() {
      if (!wrapEl) return true;
      return wrapEl.scrollTop < 80;
    }

    // 是否已滚动到「接近底部」（阈值 80px）：
    // 用一个范围而非精确相等，规避亚像素/舍入误差导致的误判
    function isNearBottom() {
      if (!wrapEl) return true;
      return wrapEl.scrollHeight - wrapEl.scrollTop - wrapEl.clientHeight < 80;
    }

    // 同步滚到底：写入 scrollTop 的同时，清掉上翻标记并隐藏浮层按钮
    function scrollToBottom() {
      if (!wrapEl) return;
      wrapEl.scrollTop = wrapEl.scrollHeight;
      userScrolledUp = false;
      showScrollButton.value = false;
    }

    // 同步滚到顶：写入 scrollTop 即可，onScroll 会根据「仍在底部之外」保持
    // 「回到底部」按钮可见，并根据 nearTop 自动隐藏本按钮
    function scrollToTop() {
      if (!wrapEl) return;
      wrapEl.scrollTop = 0;
    }

    // 内容变化后滚底：必须在 MutationObserver 回调（微任务）里同步写入 scrollTop，
    // 不能推迟到 requestAnimationFrame。MO 回调早于本帧的布局与绘制，同步滚底才能
    // 让新内容在同一帧内落进容器；交给 rAF 会晚一帧，那一帧新增的内容会溢出到可见区
    // 之外、下一帧再跳回来，流式时就是底部的高频闪烁。
    // 同一任务内的多次 DOM 变更由 MutationObserver 自身合并，仍然只滚动一次。
    // 未开启自动滚动、或用户已上翻时直接跳过。
    function scrollToBottomIfNeeded() {
      if (!props.autoScroll || userScrolledUp) return;
      scrollToBottom();
    }

    // 用户滚动时刷新「上翻」标记与浮层按钮显隐。
    // 方向判定：scrollTop 变小 = 用户主动上翻；变大（含程序滚底）不算。
    // 仅在真正回到接近底部时才解除上翻标记。
    function onScroll() {
      if (!wrapEl) return;
      const top = wrapEl.scrollTop;
      const delta = top - lastScrollTop;
      lastScrollTop = top;
      const nearBottom = isNearBottom();
      if (delta < 0) {
        userScrolledUp = true;
      } else if (nearBottom) {
        userScrolledUp = false;
      }
      showScrollButton.value = !nearBottom;
      showTopButton.value = userScrolledUp && !isNearTop();
    }

    // el-scrollbar 不对外暴露 @scroll，滚动监听与尺寸监听需手动绑定到内部 wrap
    // 内容增长（流式 token / tool_call 块追加 / 图片加载等）通过 MutationObserver 捕获
    // 容器高度变化（如底部卡片推挤）通过 ResizeObserver 捕获
    onMounted(() => {
      const sb = scrollerRef.value;
      if (!sb) return;
      wrapEl = sb.$refs.wrap;
      viewEl = sb.$refs.resize;
      if (!wrapEl) return;
      // 手动绑定滚动监听（passive 提升滚动性能，无需阻止默认行为）
      wrapEl.addEventListener('scroll', onScroll, { passive: true });
      // 触发源三：容器尺寸变化，未上翻时同步滚到底
      resizeObserver = new ResizeObserver(() => {
        if (!props.autoScroll || userScrolledUp) return;
        scrollToBottom();
      });
      resizeObserver.observe(wrapEl);
      // 触发源二：内容子树变化，同步滚到底（见 scrollToBottomIfNeeded 的说明）
      if (viewEl) {
        mutationObserver = new MutationObserver(scrollToBottomIfNeeded);
        mutationObserver.observe(viewEl, {
          subtree: true,
          childList: true,
          characterData: true,
        });
      }
    });
    // 卸载时统一解绑事件与观察器，并取消未执行的 rAF，防止内存泄漏
    onUnmounted(() => {
      if (wrapEl) {
        wrapEl.removeEventListener('scroll', onScroll);
        wrapEl = null;
      }
      viewEl = null;
      resizeObserver?.disconnect();
      resizeObserver = null;
      mutationObserver?.disconnect();
      mutationObserver = null;
    });

    return { scrollerRef, showScrollButton, showTopButton, onScroll, scrollToBottom, scrollToTop };
  },
});
</script>
