(() => {
  'use strict';

  const TOTAL_FRAMES = 208;
  const FRAME_DIR = './frames';
  const CONCURRENCY = 12;

  const canvas = document.getElementById('sequence-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const atmoCanvas = document.getElementById('atmosphere-canvas');
  const atmoCtx = atmoCanvas.getContext('2d');

  const preloader = document.getElementById('preloader');
  const preloaderBar = document.getElementById('preloader-bar');
  const preloaderPercent = document.getElementById('preloader-percent');
  const preloaderStatus = document.getElementById('preloader-status');

  const navProgressBar = document.getElementById('nav-progress-bar');

  const frames = new Array(TOTAL_FRAMES).fill(null);
  let loadedCount = 0;
  let isReady = false;

  // Viewport & Smooth Scroll State
  let vw = window.innerWidth;
  let vh = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  let targetProgress = 0;
  let currentProgress = 0;
  let lastRenderedFrame = -1;
  let lastRenderedAlpha = -1;

  // Subtle 3D Pointer Parallax
  let pointerTargetX = 0;
  let pointerTargetY = 0;
  let pointerX = 0;
  let pointerY = 0;

  // Atmospheric Particles
  const PARTICLE_COUNT = 28;
  const particles = Array.from({ length: PARTICLE_COUNT }, () => ({
    x: Math.random(),
    y: Math.random(),
    radius: 0.7 + Math.random() * 1.8,
    speedY: 0.012 + Math.random() * 0.022,
    driftX: (Math.random() - 0.5) * 0.012,
    alpha: 0.14 + Math.random() * 0.3,
    phase: Math.random() * Math.PI * 2,
  }));

  function frameUrl(index) {
    const num = String(index + 1).padStart(3, '0');
    return `${FRAME_DIR}/ezgif-frame-${num}.jpg`;
  }

  function resize() {
    vw = window.innerWidth;
    vh = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    canvas.style.width = `${vw}px`;
    canvas.style.height = `${vh}px`;

    atmoCanvas.width = Math.round(vw * dpr);
    atmoCanvas.height = Math.round(vh * dpr);
    atmoCanvas.style.width = `${vw}px`;
    atmoCanvas.style.height = `${vh}px`;

    lastRenderedFrame = -1;
  }

  async function loadSingleFrame(index) {
    const url = frameUrl(index);
    try {
      if (typeof createImageBitmap === 'function') {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        frames[index] = await createImageBitmap(blob);
      } else {
        await loadImageFallback(index, url);
      }
    } catch {
      await loadImageFallback(index, url).catch(() => null);
    } finally {
      loadedCount += 1;
      updatePreloader();
    }
  }

  function loadImageFallback(index, url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        frames[index] = img;
        resolve();
      };
      img.onerror = reject;
      img.src = url;
    });
  }

  function updatePreloader() {
    const pct = Math.min(100, Math.round((loadedCount / TOTAL_FRAMES) * 100));
    preloaderBar.style.width = `${pct}%`;
    preloaderPercent.textContent = `${pct}%`;

    if (pct < 35) {
      preloaderStatus.textContent = 'BUFFERING KEYFRAMES';
    } else if (pct < 95) {
      preloaderStatus.textContent = 'DECODING MOTION FRAMES';
    } else {
      preloaderStatus.textContent = 'STAGE READY';
    }

    if (!isReady && loadedCount >= TOTAL_FRAMES) {
      revealStage();
    }
  }

  function revealStage() {
    if (isReady) return;
    isReady = true;
    preloader.classList.add('is-ready');
    lastRenderedFrame = -1;
    const exact = currentProgress * (TOTAL_FRAMES - 1);
    renderFrame(Math.floor(exact), exact - Math.floor(exact));
  }

  async function preloadAllFrames() {
    const order = [];
    const seen = new Set();
    for (let i = 0; i < TOTAL_FRAMES; i += 8) {
      order.push(i);
      seen.add(i);
    }
    for (let i = 0; i < TOTAL_FRAMES; i++) {
      if (!seen.has(i)) order.push(i);
    }

    let cursor = 0;
    async function worker() {
      while (cursor < order.length) {
        const idx = order[cursor++];
        await loadSingleFrame(idx);
      }
    }

    const fallbackReveal = setTimeout(() => {
      if (!isReady && frames[0]) revealStage();
    }, 4500);

    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    clearTimeout(fallbackReveal);
    revealStage();
  }

  function getNearestAvailableFrame(index) {
    if (frames[index]) return frames[index];
    for (let offset = 1; offset < TOTAL_FRAMES; offset++) {
      if (index - offset >= 0 && frames[index - offset]) return frames[index - offset];
      if (index + offset < TOTAL_FRAMES && frames[index + offset]) return frames[index + offset];
    }
    return null;
  }

  function drawCoverFrame(source, alpha) {
    if (!source) return;
    const sw = source.width || source.naturalWidth;
    const sh = source.height || source.naturalHeight;
    if (!sw || !sh) return;

    const cw = canvas.width;
    const ch = canvas.height;

    // Slight overscan (1.026x) allows subtle parallax without exposing canvas edges
    const overscan = 1.026;
    const baseScale = Math.max(cw / sw, ch / sh) * overscan;
    const dw = sw * baseScale;
    const dh = sh * baseScale;

    const extraX = dw - cw;
    const extraY = dh - ch;

    const parallaxRangeX = Math.min(extraX * 0.45, cw * 0.012);
    const parallaxRangeY = Math.min(extraY * 0.35, ch * 0.008);

    // Top-biased anchor (0.08) preserves headroom across the full scroll sequence
    const dx = -extraX * 0.5 - pointerX * parallaxRangeX;
    const dy = -extraY * 0.08 - pointerY * parallaxRangeY;

    ctx.globalAlpha = alpha;
    ctx.drawImage(source, dx, dy, dw, dh);
  }

  function renderFrame(indexA, blendAlpha) {
    const frameA = getNearestAvailableFrame(indexA);
    if (!frameA) return;

    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#050203';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    drawCoverFrame(frameA, 1);

    const indexB = Math.min(TOTAL_FRAMES - 1, indexA + 1);
    if (blendAlpha > 0.015 && indexB !== indexA) {
      const frameB = frames[indexB];
      if (frameB) {
        drawCoverFrame(frameB, blendAlpha);
      }
    }
    ctx.restore();
  }

  function renderAtmosphere(dt, velocity) {
    atmoCtx.clearRect(0, 0, atmoCanvas.width, atmoCanvas.height);
    const speedBoost = 1 + Math.min(velocity * 32, 4.5);

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.y -= p.speedY * speedBoost * dt;
      p.x += (p.driftX + Math.sin(p.phase + performance.now() * 0.0005) * 0.003) * dt;

      if (p.y < -0.04) p.y = 1.04;
      if (p.x < -0.04) p.x = 1.04;
      if (p.x > 1.04) p.x = -0.04;

      const px = (p.x + pointerX * 0.01) * atmoCanvas.width;
      const py = (p.y + pointerY * 0.01) * atmoCanvas.height;
      const r = p.radius * dpr;

      const grad = atmoCtx.createRadialGradient(px, py, 0, px, py, r * 3.5);
      grad.addColorStop(0, `rgba(255, 70, 88, ${p.alpha})`);
      grad.addColorStop(0.5, `rgba(229, 25, 44, ${p.alpha * 0.35})`);
      grad.addColorStop(1, 'rgba(229, 25, 44, 0)');

      atmoCtx.fillStyle = grad;
      atmoCtx.beginPath();
      atmoCtx.arc(px, py, r * 3.5, 0, Math.PI * 2);
      atmoCtx.fill();
    }
  }

  function getMaxScroll() {
    return Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  }

  function syncTargetFromScroll() {
    targetProgress = Math.max(0, Math.min(1, window.scrollY / getMaxScroll()));
  }

  function updateHUD(progress) {
    navProgressBar.style.width = `${(progress * 100).toFixed(2)}%`;
  }

  let lastTime = performance.now();
  function tick(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    // Exponential damping (frame-rate independent buttery smoothing across entire page)
    const smoothFactor = 1 - Math.exp(-10.5 * dt);
    const prevProgress = currentProgress;
    currentProgress += (targetProgress - currentProgress) * smoothFactor;
    if (Math.abs(targetProgress - currentProgress) < 0.00005) {
      currentProgress = targetProgress;
    }

    const pointerEase = 1 - Math.exp(-6.5 * dt);
    pointerX += (pointerTargetX - pointerX) * pointerEase;
    pointerY += (pointerTargetY - pointerY) * pointerEase;

    const exactFrame = currentProgress * (TOTAL_FRAMES - 1);
    const indexA = Math.floor(exactFrame);
    const blendAlpha = exactFrame - indexA;

    const pointerMoved =
      Math.abs(pointerTargetX - pointerX) > 0.001 || Math.abs(pointerTargetY - pointerY) > 0.001;

    if (
      indexA !== lastRenderedFrame ||
      Math.abs(blendAlpha - lastRenderedAlpha) > 0.004 ||
      pointerMoved
    ) {
      renderFrame(indexA, blendAlpha);
      lastRenderedFrame = indexA;
      lastRenderedAlpha = blendAlpha;
    }

    const velocity = Math.abs(currentProgress - prevProgress) / Math.max(dt, 0.001);
    renderAtmosphere(dt, velocity);
    updateHUD(currentProgress);

    requestAnimationFrame(tick);
  }

  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('scroll', syncTargetFromScroll, { passive: true });

  window.addEventListener(
    'pointermove',
    (e) => {
      pointerTargetX = (e.clientX / vw - 0.5) * 2;
      pointerTargetY = (e.clientY / vh - 0.5) * 2;
    },
    { passive: true }
  );

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      resumeModal?.classList.add('hidden');
      return;
    }
    if (e.target.closest('input, textarea')) return;
  });

  /* === Stitch Interactive Portfolio Components === */
  const menuToggle = document.getElementById('mobile-menu-toggle');
  const mobileMenu = document.getElementById('mobile-menu');
  const menuIcon = document.getElementById('mobile-menu-icon');

  if (menuToggle && mobileMenu && menuIcon) {
    menuToggle.addEventListener('click', () => {
      const isHidden = mobileMenu.classList.contains('hidden');
      mobileMenu.classList.toggle('hidden');
      menuToggle.setAttribute('aria-expanded', isHidden ? 'true' : 'false');
      menuIcon.textContent = isHidden ? 'close' : 'menu';
    });

    document.querySelectorAll('.mobile-nav-link').forEach((link) => {
      link.addEventListener('click', () => {
        mobileMenu.classList.add('hidden');
        menuToggle.setAttribute('aria-expanded', 'false');
        menuIcon.textContent = 'menu';
      });
    });
  }

  const revealEls = document.querySelectorAll('.reveal-section');
  if ('IntersectionObserver' in window) {
    const revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
          }
        });
      },
      { threshold: 0.1 }
    );
    revealEls.forEach((el) => revealObserver.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add('is-visible'));
  }

  const navLinks = document.querySelectorAll('.nav-link');
  const sections = document.querySelectorAll('main section[id]');
  if ('IntersectionObserver' in window) {
    const navObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const id = entry.target.getAttribute('id');
            navLinks.forEach((link) => {
              const target = link.getAttribute('data-nav-link');
              if (target === id) {
                link.classList.add('text-on-surface', 'border-crimson-red');
                link.classList.remove('text-on-surface-variant', 'border-transparent');
              } else {
                link.classList.remove('text-on-surface', 'border-crimson-red');
                link.classList.add('text-on-surface-variant', 'border-transparent');
              }
            });
          }
        });
      },
      { rootMargin: '-35% 0px -55% 0px' }
    );
    sections.forEach((section) => navObserver.observe(section));
  }

  const resumeModal = document.getElementById('resume-modal');
  const openResumeBtn = document.getElementById('open-resume-btn');
  const closeResumeBtn = document.getElementById('close-resume-modal');

  if (openResumeBtn && resumeModal && closeResumeBtn) {
    openResumeBtn.addEventListener('click', () => resumeModal.classList.remove('hidden'));
    closeResumeBtn.addEventListener('click', () => resumeModal.classList.add('hidden'));
    resumeModal.addEventListener('click', (e) => {
      if (e.target === resumeModal) resumeModal.classList.add('hidden');
    });
  }

  const contactForm = document.getElementById('contact-form');
  const contactStatus = document.getElementById('contact-status');
  if (contactForm && contactStatus) {
    contactForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const nameVal = document.getElementById('contact-name').value.trim();
      const emailVal = document.getElementById('contact-email').value.trim();
      const msgVal = document.getElementById('contact-message').value.trim();

      contactStatus.classList.remove('hidden');
      if (!nameVal || !emailVal || !msgVal) {
        contactStatus.textContent = 'Please complete your name, email, and message.';
        return;
      }
      contactStatus.textContent = 'Message prepared for Sanskar Vijay Lonari — thank you for reaching out!';
      contactForm.reset();
    });
  }

  // Initialize Canvas & Preload Sequence
  resize();
  syncTargetFromScroll();
  currentProgress = targetProgress;
  updateHUD(currentProgress);
  preloadAllFrames();
  requestAnimationFrame(tick);
})();
