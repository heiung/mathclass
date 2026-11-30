// Copyright (c) 2026 HeiuNG. All Rights Reserved.
/**
 * Highlights the active legal article tab in `.policy-toc` while clicking,
 * navigating via hash anchors, or scrolling through `.policy-section` blocks.
 */
export function initPolicyToc() {
  if (typeof document === 'undefined') return;

  const setup = () => {
    const toc = document.querySelector('nav.policy-toc');
    if (!toc) return;

    const sidebar = toc.closest('.policy-sidebar');
    const links = [...toc.querySelectorAll('a[href^="#"]')];
    const items = links
      .map((link) => {
        const href = link.getAttribute('href') || '';
        const id = href.slice(1);
        const section = id ? document.getElementById(id) : null;
        return section ? { id, link, section } : null;
      })
      .filter(Boolean);

    if (items.length === 0) return;

    let activeId = '';
    let manualTargetId = '';
    let manualTimer = null;
    let scrollRaf = 0;

    const setActive = (nextId, keepInSidebar = false) => {
      if (!nextId || nextId === activeId) return;
      activeId = nextId;
      for (const item of items) {
        const isCurrent = item.id === nextId;
        item.link.classList.toggle('is-active', isCurrent);
        if (isCurrent) {
          item.link.setAttribute('aria-current', 'location');
          if (keepInSidebar && sidebar && sidebar.scrollHeight > sidebar.clientHeight + 4) {
            const top = item.link.offsetTop - 16;
            const bottom = item.link.offsetTop + item.link.offsetHeight + 16;
            if (top < sidebar.scrollTop) {
              sidebar.scrollTop = Math.max(0, top);
            } else if (bottom > sidebar.scrollTop + sidebar.clientHeight) {
              sidebar.scrollTop = bottom - sidebar.clientHeight;
            }
          }
        } else {
          item.link.removeAttribute('aria-current');
        }
      }
    };

    const resolveActiveId = () => {
      const docEl = document.documentElement;
      const scrollY = window.scrollY || docEl.scrollTop || 0;
      if (scrollY + window.innerHeight >= docEl.scrollHeight - 24) {
        return items[items.length - 1].id;
      }

      let current = items[0].id;
      for (const item of items) {
        if (item.section.getBoundingClientRect().top <= 148) {
          current = item.id;
        } else {
          break;
        }
      }
      return current;
    };

    const syncFromScroll = () => {
      scrollRaf = 0;
      if (manualTargetId) return;
      setActive(resolveActiveId(), true);
    };

    const scheduleSync = () => {
      if (scrollRaf) return;
      scrollRaf = window.requestAnimationFrame(syncFromScroll);
    };

    const lockTarget = (id) => {
      manualTargetId = id;
      if (manualTimer) window.clearTimeout(manualTimer);
      manualTimer = window.setTimeout(() => {
        manualTargetId = '';
      }, 700);
      setActive(id, true);
    };

    for (const item of items) {
      item.link.addEventListener('click', () => {
        lockTarget(item.id);
      });
    }

    const syncFromHash = () => {
      const hashId = (window.location.hash || '').replace(/^#/, '');
      if (hashId && items.some((item) => item.id === hashId)) {
        lockTarget(hashId);
        return true;
      }
      return false;
    };

    window.addEventListener('scroll', scheduleSync, { passive: true });
    window.addEventListener('resize', scheduleSync, { passive: true });
    window.addEventListener('hashchange', () => {
      if (!syncFromHash()) setActive(resolveActiveId(), true);
    });

    if (!syncFromHash()) {
      setActive(resolveActiveId(), false);
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', setup, { once: true });
  } else {
    setup();
  }
}
