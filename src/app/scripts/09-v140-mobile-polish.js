/* ===== v140 移动端现场体验：底部快捷导航栏 + 回顶浮钮 + 视图同步 ===== */
(function(){
  const ITEMS = [
    { v: 'workbench', icon: '◪', label: '工作台' },
    { v: 'list',      icon: '☰', label: '项目' },
    { v: 'board',     icon: '▤', label: '看板' },
    { v: 'ledger',    icon: '▦', label: '台账' }
  ];

  function mountMobileBar(){
    if(document.getElementById('mobTabBar140')) return;
    const isEditable = (typeof can130 === 'undefined' || can130) && typeof window.afOpenModal === 'function';
    const nav = document.createElement('nav');
    nav.id = 'mobTabBar140';
    nav.className = 'mobTabBar140';
    nav.setAttribute('aria-label', '移动端快捷导航');
    nav.innerHTML = ITEMS.map(it =>
      '<button type="button" data-mobv="' + it.v + '"><i aria-hidden="true">' + it.icon + '</i><span>' + it.label + '</span></button>'
    ).join('') + (isEditable ? '<button type="button" class="mobAf140" data-mobaf="1"><i aria-hidden="true">⚡</i><span>速记</span></button>' : '');
    document.body.appendChild(nav);

    nav.addEventListener('click', e => {
      const af = e.target.closest('[data-mobaf]');
      if(af){
        if(typeof window.afOpenModal === 'function'){
          window.afOpenModal({ mode: ui && ui.view === 'ledger' ? 'ledger' : 'auto' });
        }
        return;
      }
      const btn = e.target.closest('[data-mobv]');
      if(!btn) return;
      const targetView = btn.dataset.mobv;
      const segBtn = document.querySelector('#viewSeg button[data-v="' + targetView + '"]');
      if(segBtn) segBtn.click();
      else if(typeof ui !== 'undefined' && typeof render === 'function'){
        ui.view = targetView;
        render();
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      syncActiveTab();
    });

    const topBtn = document.createElement('button');
    topBtn.type = 'button';
    topBtn.id = 'mobTopBtn140';
    topBtn.className = 'mobTopBtn140';
    topBtn.setAttribute('aria-label', '回到顶部');
    topBtn.title = '回到顶部';
    topBtn.textContent = '↑';
    topBtn.onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });
    document.body.appendChild(topBtn);

    let ticking = false;
    const checkScroll = () => {
      ticking = false;
      topBtn.classList.toggle('on', window.scrollY > 420);
    };
    window.addEventListener('scroll', () => {
      if(!ticking){ ticking = true; requestAnimationFrame(checkScroll); }
    }, { passive: true });

    syncActiveTab();
  }

  function syncActiveTab(){
    const nav = document.getElementById('mobTabBar140');
    if(!nav || typeof ui === 'undefined') return;
    nav.querySelectorAll('[data-mobv]').forEach(b => {
      const active = b.dataset.mobv === ui.view;
      b.classList.toggle('on', active);
      b.setAttribute('aria-current', active ? 'page' : 'false');
    });
  }

  const origSyncShell = typeof syncShell === 'function' ? syncShell : null;
  if(origSyncShell){
    window.syncShell = function(){
      origSyncShell.apply(this, arguments);
      syncActiveTab();
    };
  }
  const viewSeg = document.getElementById('viewSeg');
  if(viewSeg && typeof MutationObserver !== 'undefined'){
    new MutationObserver(syncActiveTab).observe(viewSeg, { attributes: true, subtree: true, attributeFilter: ['class'] });
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountMobileBar);
  else mountMobileBar();
})();
