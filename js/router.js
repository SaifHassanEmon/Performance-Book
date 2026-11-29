/* ============================================================
   Router — Simple SPA Hash-based Router
   ============================================================ */

const Router = (() => {
  const routes = {};
  let currentPage = null;
  let previousPage = null;

  let beforeNavigateHook = null;
  let ignoreHashChange = false;

  function register(name, renderFn) {
    routes[name] = renderFn;
  }

  function registerBeforeNavigate(hookFn) {
    beforeNavigateHook = hookFn;
  }

  function clearBeforeNavigate() {
    beforeNavigateHook = null;
  }

  function navigate(page, opts = {}) {
    // Check navigation interception hook
    if (beforeNavigateHook && !opts.force) {
      const proceed = beforeNavigateHook(page);
      if (!proceed) {
        const hash = window.location.hash.replace('#', '') || 'home';
        if (hash !== currentPage) {
          ignoreHashChange = true;
          window.location.hash = currentPage;
        }
        return;
      }
    }

    // Route guards based on authentication and roles
    const user = typeof Auth !== 'undefined' ? Auth.getCurrentUser() : null;
    
    if (!user) {
      if (page !== 'login') {
        page = 'login';
      }
    } else {
      const isAdmin = user.isAdmin || user.role === 'admin';
      const isCoAdmin = user.isCoAdmin || user.role === 'co-admin';
      if (page === 'login') {
        // Authenticated users never see the login page
        page = 'home';
      } else if (page === 'supervisor') {
        // Only supervisors and admins can view the supervisor review page
        const isSuper = user.isSupervisor || user.role === 'supervisor';
        if (!isSuper && !isAdmin) {
          page = 'home';
        }
      } else if (page === 'admin') {
        // Only admins and co-admins can view the admin panel
        if (!isAdmin && !isCoAdmin) {
          page = 'home';
        }
      }
    }

    if (currentPage === page && !opts.force) return;
    
    previousPage = currentPage;
    currentPage = page;
    
    // Update hash
    window.location.hash = page;
    
    render(opts);
  }

  let _pendingRenderTimer = null; // Cancel overlapping scheduled renders

  function render(opts = {}) {
    const mainContent = document.getElementById('main-content');
    if (!mainContent) return;

    const renderFn = routes[currentPage];
    if (!renderFn) {
      console.warn(`No route found for: ${currentPage}`);
      return;
    }

    // Cancel any previously scheduled render to prevent overlapping async
    // page renders that clear the DOM mid-fetch and leave a loading spinner.
    if (_pendingRenderTimer !== null) {
      clearTimeout(_pendingRenderTimer);
      _pendingRenderTimer = null;
    }

    // Page exit animation
    mainContent.classList.add('page-exit');

    // Snapshot the target page so stale callbacks can self-abort
    const renderPage = currentPage;

    _pendingRenderTimer = setTimeout(async () => {
      _pendingRenderTimer = null;

      // If another navigation fired while we waited, skip this stale render
      if (currentPage !== renderPage) return;

      mainContent.classList.remove('page-exit');
      mainContent.innerHTML = '';
      mainContent.removeAttribute('style'); // Reset inline style overrides from other pages

      try {
        await renderFn(mainContent, opts);
      } catch (err) {
        console.error(`Page render error on '${renderPage}':`, err);
        mainContent.innerHTML = `
          <div style="padding:2rem;text-align:center;">
            <div style="font-size:2.5rem;margin-bottom:1rem;">&#9888;&#65039;</div>
            <h3>Something went wrong loading this page</h3>
            <p style="color:var(--text-secondary);margin-top:.5rem;font-size:.875rem;">${err.message || 'Unknown error'}</p>
            <button onclick="Router.navigate('home',{force:true})" style="margin-top:1rem;" class="btn btn-primary">Go Home</button>
          </div>`;
      }

      // Page enter animation
      mainContent.classList.add('page-enter');
      setTimeout(() => mainContent.classList.remove('page-enter'), 300);

      // Update navigation
      updateNav();
      updateHeader();

      // Re-apply translations
      I18n.applyLanguage();

      // Scroll to top
      mainContent.scrollTop = 0;
      window.scrollTo(0, 0);
    }, 150);
  }

  function updateNav() {
    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(item => {
      const page = item.getAttribute('data-page');
      item.classList.toggle('active', page === currentPage);
    });

    // Show/hide bottom nav for sub-pages
    const bottomNav = document.getElementById('bottom-nav');
    const subPages = ['yearly-plan', 'practical-page', 'login', 'supervisor', 'admin', 'salat', 'profile'];
    if (bottomNav) {
      bottomNav.style.display = subPages.includes(currentPage) ? 'none' : '';
    }
  }

  function updateHeader() {
    const title = document.getElementById('header-title');
    const backBtn = document.getElementById('header-back-btn');
    const helpBtn = document.getElementById('header-help-btn');
    const supervisorBtn = document.getElementById('header-supervisor-btn');
    const adminBtn = document.getElementById('header-admin-btn');
    
    const user = typeof Auth !== 'undefined' ? Auth.getCurrentUser() : null;
    const isAdmin = user && (user.isAdmin || user.role === 'admin');
    
    const pageTitles = {
      'home': 'header.title',
      'daily-report': 'daily.title',
      'monthly-plan': 'monthly.title',
      'yearly-plan': 'yearly.title',
      'analytics': 'analytics.title',
      'settings': 'settings.title',
      'practical-page': 'practical.title',
      'salat': 'salat.trackerTitle',
      'profile': 'profile.title',
      'supervisor': 'Supervisor View',
      'admin': 'Admin Panel'
    };

    if (title) {
      title.textContent = I18n.t(pageTitles[currentPage] || 'header.title');
    }

    // Show back button for sub-pages (not showing back btn for main dashboard links)
    const mainPages = ['home', 'daily-report', 'monthly-plan', 'analytics', 'settings', 'login'];
    if (backBtn) {
      backBtn.style.display = mainPages.includes(currentPage) ? 'none' : '';
    }
    if (helpBtn) {
      helpBtn.style.display = currentPage === 'daily-report' ? '' : 'none';
    }

    if (supervisorBtn) {
      const isSuper = user && (user.isSupervisor || user.role === 'supervisor' || user.isAdmin || user.role === 'admin');
      supervisorBtn.style.display = (currentPage === 'home' && user && isSuper) ? '' : 'none';
    }
    if (adminBtn) {
      const isCoAdmin = user && (user.isCoAdmin || user.role === 'co-admin');
      adminBtn.style.display = (currentPage === 'home' && user && (isAdmin || isCoAdmin)) ? '' : 'none';
    }
  }

  function back() {
    if (previousPage) {
      navigate(previousPage);
    } else {
      navigate('home');
    }
  }

  function getCurrentPage() {
    return currentPage;
  }

  function init() {
    // Handle hash changes
    window.addEventListener('hashchange', () => {
      if (ignoreHashChange) {
        ignoreHashChange = false;
        return;
      }
      const hash = window.location.hash.replace('#', '') || 'home';
      if (hash !== currentPage) {
        navigate(hash);
      }
    });

    // Handle back button
    const backBtn = document.getElementById('header-back-btn');
    if (backBtn) {
      backBtn.addEventListener('click', back);
    }

    // Handle fullscreen toggle button
    const fsBtn = document.getElementById('header-fullscreen-btn');
    if (fsBtn) {
      fsBtn.addEventListener('click', () => {
        if (!document.fullscreenElement) {
          if (document.documentElement.requestFullscreen) {
            document.documentElement.requestFullscreen().catch(() => {});
          } else if (document.documentElement.webkitRequestFullscreen) {
            document.documentElement.webkitRequestFullscreen();
          }
        } else {
          if (document.exitFullscreen) {
            document.exitFullscreen().catch(() => {});
          } else if (document.webkitExitFullscreen) {
            document.webkitExitFullscreen();
          }
        }
      });

      const updateFsIcon = () => {
        if (document.fullscreenElement) {
          fsBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/></svg>';
          fsBtn.setAttribute('title', 'Exit Fullscreen');
        } else {
          fsBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>';
          fsBtn.setAttribute('title', 'Toggle Fullscreen');
        }
      };

      document.addEventListener('fullscreenchange', updateFsIcon);
      document.addEventListener('webkitfullscreenchange', updateFsIcon);
    }

    // Handle help button → practical page
    const helpBtn = document.getElementById('header-help-btn');
    if (helpBtn) {
      helpBtn.addEventListener('click', () => navigate('practical-page'));
    }

    // Handle supervisor view toggle button
    const supervisorBtn = document.getElementById('header-supervisor-btn');
    if (supervisorBtn) {
      supervisorBtn.addEventListener('click', () => navigate('supervisor'));
    }

    // Handle admin panel toggle button
    const adminBtn = document.getElementById('header-admin-btn');
    if (adminBtn) {
      adminBtn.addEventListener('click', () => navigate('admin'));
    }

    // Handle nav clicks
    document.querySelectorAll('.nav-item').forEach(item => {
      item.addEventListener('click', () => {
        const page = item.getAttribute('data-page');
        navigate(page);
      });
    });

    // Initial route
    const hash = window.location.hash.replace('#', '') || 'home';
    navigate(hash, { force: true });
  }

  return { register, navigate, back, getCurrentPage, init, registerBeforeNavigate, clearBeforeNavigate };
})();
