/* Radiant Soul Clinic: main script */

const BOOKING_ENDPOINT = 'https://script.google.com/macros/s/AKfycbwxOPVc93z7fnLbGbJjiCt98kSn61J39Op1ff0A1SHwYQ2D1FMVHppgeJvMCtp0gxuS/exec'; // Google Apps Script web app
// The Apps Script / sheet accepts exactly these POST fields: name, phone, concern, concern_duration,
// page_url, submitted_at, utm_source, utm_medium, utm_campaign, utm_term, utm_content, gclid, fbclid,
// website (honeypot). It always replies with JSON: {"ok":true} or {"ok":false,"error":"invalid"|"server"}.

(() => {
  'use strict';

  /* Header: solid, fixed state after 40px of scroll */
  const initHeaderScroll = () => {
    const header = document.querySelector('.site-header');
    if (!header) return;

    const SCROLL_THRESHOLD = 40;
    let isTicking = false;

    const updateHeader = () => {
      header.classList.toggle('is-scrolled', window.scrollY > SCROLL_THRESHOLD);
      isTicking = false;
    };

    window.addEventListener('scroll', () => {
      if (isTicking) return;
      isTicking = true;
      window.requestAnimationFrame(updateHeader);
    }, { passive: true });

    updateHeader();
  };

  /* Reveal on scroll: .reveal elements get .is-visible at 15% in view.
     Without IntersectionObserver or with reduced motion, nothing is hidden. */
  const initReveal = () => {
    const items = document.querySelectorAll('.reveal');
    if (!items.length || !('IntersectionObserver' in window)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.15 });

    /* Anything already in view on load is shown straight away, without the
       animation, so content near the top (e.g. the booking panel) never
       flickers or waits to appear. */
    const viewportHeight = window.innerHeight;
    const instantItems = [];
    items.forEach((item) => {
      const rect = item.getBoundingClientRect();
      if (rect.top < viewportHeight && rect.bottom > 0) {
        item.classList.add('is-visible', 'reveal--instant');
        instantItems.push(item);
      } else {
        observer.observe(item);
      }
    });
    document.documentElement.classList.add('js-reveal');

    /* Hand back the normal transitions (e.g. hover lifts) after the first paint */
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      instantItems.forEach((item) => item.classList.remove('reveal--instant'));
    }));
  };

  /* Sideways scrollers ([data-scroller]): only a tab stop while they
     actually overflow, so the desktop grid isn't an empty focus target. */
  const initScrollers = () => {
    const scrollers = document.querySelectorAll('[data-scroller]');
    if (!scrollers.length || !('ResizeObserver' in window)) return;

    const updateFocusable = (scroller) => {
      const isScrollable = scroller.scrollWidth > scroller.clientWidth + 1;
      if (isScrollable) {
        scroller.setAttribute('tabindex', '0');
      } else {
        scroller.removeAttribute('tabindex');
      }
    };

    const observer = new ResizeObserver((entries) => {
      entries.forEach((entry) => updateFocusable(entry.target));
    });

    scrollers.forEach((scroller) => observer.observe(scroller));
  };

  /* Review carousel ([data-carousel]): transform-based endless slider.
     A full set of clones sits before and after the real cards, so it can
     always slide on by one card and then jump silently back to the real
     card. Autoplay every 4s; it pauses on hover, keyboard focus, touch
     (resumes 2s after), an expanded review, off-screen and a hidden tab.
     Reduced motion: still advances, but switches cards instantly. */
  const setupCarousel = (root) => {
    const viewport = root.querySelector('[data-carousel-viewport]');
    const track = root.querySelector('[data-carousel-track]');
    const controls = root.querySelector('[data-carousel-controls]');
    const prevBtn = root.querySelector('[data-carousel-prev]');
    const nextBtn = root.querySelector('[data-carousel-next]');
    const dotsWrap = root.querySelector('[data-carousel-dots]');
    if (!viewport || !track || !controls || !prevBtn || !nextBtn || !dotsWrap) return;

    const realCards = Array.from(track.children);
    const count = realCards.length;
    if (count < 2) return;

    const AUTOPLAY_DELAY = 4000;
    const TOUCH_RESUME_DELAY = 2000;
    const SLIDE_DURATION = 700;
    const DRAG_THRESHOLD = 50;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    /* Clones: hidden from assistive tech, never focusable, no duplicate ids */
    const makeClone = (card, index) => {
      const clone = card.cloneNode(true);
      clone.setAttribute('aria-hidden', 'true');
      clone.inert = true;
      clone.dataset.cloneOf = String(index);
      clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
      clone.querySelectorAll('[aria-controls]').forEach((el) => el.removeAttribute('aria-controls'));
      clone.querySelectorAll('button, a').forEach((el) => el.setAttribute('tabindex', '-1'));
      return clone;
    };
    track.prepend(...realCards.map(makeClone));
    track.append(...realCards.map(makeClone));

    /* position = index into track.children; real cards are count..2*count-1 */
    let position = count;
    let isAnimating = false;
    let settleTimer = null;
    let autoplayTimer = null;
    let touchTimer = null;
    const holds = new Set();

    const allCards = () => Array.from(track.children);
    const realIndex = () => (((position - count) % count) + count) % count;

    const setTransform = (animate) => {
      const target = allCards()[position];
      if (!target) return;
      const shouldAnimate = animate && !reduceMotion.matches;
      track.classList.toggle('is-instant', !shouldAnimate);
      track.style.transform = `translateX(${-target.offsetLeft}px)`;
      return shouldAnimate;
    };

    /* Back onto the real card without any visible movement */
    const normalise = () => {
      window.clearTimeout(settleTimer);
      isAnimating = false;
      if (position >= count && position < count * 2) return;
      position = count + realIndex();
      setTransform(false);
      void track.offsetWidth; /* commit the jump before any new transition */
    };

    const renderDots = () => {
      const active = realIndex();
      Array.from(dotsWrap.children).forEach((dot, i) => {
        dot.setAttribute('aria-current', String(i === active));
      });
    };

    const goTo = (newPosition) => {
      if (isAnimating) normalise();
      position = newPosition;
      renderDots();
      const animated = setTransform(true);
      if (!animated) {
        normalise();
        return;
      }
      isAnimating = true;
      /* transitionend can be skipped (e.g. hidden tab), so settle on a timer too */
      settleTimer = window.setTimeout(normalise, SLIDE_DURATION + 50);
    };

    track.addEventListener('transitionend', (event) => {
      if (event.target === track && event.propertyName === 'transform') normalise();
    });

    const step = (direction) => {
      if (isAnimating) normalise();
      goTo(position + direction);
    };

    const goToReal = (index) => {
      if (isAnimating) normalise();
      goTo(count + index);
    };

    /* Autoplay */
    const canAutoplay = () => holds.size === 0 && !track.querySelector('.review-card.is-expanded');

    const stopAutoplay = () => {
      window.clearTimeout(autoplayTimer);
      autoplayTimer = null;
    };

    const scheduleAutoplay = () => {
      stopAutoplay();
      if (!canAutoplay()) return;
      autoplayTimer = window.setTimeout(() => {
        autoplayTimer = null;
        if (!canAutoplay()) return;
        step(1);
        scheduleAutoplay();
      }, AUTOPLAY_DELAY);
    };

    /* Start or stop to match the current state; a running timer is left alone */
    const updateAutoplay = () => {
      if (!canAutoplay()) {
        stopAutoplay();
      } else if (!autoplayTimer) {
        scheduleAutoplay();
      }
    };

    const setHold = (reason, isOn) => {
      if (isOn) {
        holds.add(reason);
      } else {
        holds.delete(reason);
      }
      updateAutoplay();
    };

    /* Buttons and dots: move, then a fresh 4s from the new position */
    prevBtn.addEventListener('click', () => {
      step(-1);
      scheduleAutoplay();
    });

    nextBtn.addEventListener('click', () => {
      step(1);
      scheduleAutoplay();
    });

    dotsWrap.replaceChildren(...realCards.map((_, i) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'reviews__dot';
      dot.setAttribute('aria-label', `Show review ${i + 1} of ${count}`);
      dot.addEventListener('click', () => {
        goToReal(i);
        scheduleAutoplay();
      });
      return dot;
    }));
    controls.hidden = false;

    /* Hover (mouse/pen; touch has its own hold) */
    root.addEventListener('pointerenter', (event) => {
      if (event.pointerType !== 'touch') setHold('hover', true);
    });
    root.addEventListener('pointerleave', (event) => {
      if (event.pointerType !== 'touch') setHold('hover', false);
    });

    /* Keyboard focus inside the slider. A focused card that is out of
       view (e.g. tabbing to a "Read more") is slid into view. */
    root.addEventListener('focusin', (event) => {
      if (event.target.matches(':focus-visible')) setHold('focus', true);
      const card = event.target.closest('.review-card');
      if (!card || card.dataset.cloneOf !== undefined) return;
      const index = realCards.indexOf(card);
      const left = card.offsetLeft - allCards()[position].offsetLeft;
      if (left < 0 || left + card.offsetWidth > viewport.clientWidth + 1) goToReal(index);
    });
    root.addEventListener('focusout', (event) => {
      if (!root.contains(event.relatedTarget)) setHold('focus', false);
    });

    /* Safety net for browsers without overflow: clip */
    viewport.addEventListener('scroll', () => { viewport.scrollLeft = 0; });

    /* Swipe / drag (touch and mouse) */
    let drag = null;
    let suppressClick = false;

    const releaseTouch = () => {
      window.clearTimeout(touchTimer);
      touchTimer = window.setTimeout(() => setHold('touch', false), TOUCH_RESUME_DELAY);
    };

    viewport.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'touch') {
        window.clearTimeout(touchTimer);
        setHold('touch', true);
      }
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (isAnimating) normalise();
      drag = {
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        base: -allCards()[position].offsetLeft,
        dx: 0,
        isActive: false,
      };
    });

    viewport.addEventListener('pointermove', (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (!drag.isActive) {
        if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(dy)) return;
        drag.isActive = true;
        viewport.classList.add('is-dragging');
        track.classList.add('is-instant');
        try {
          viewport.setPointerCapture(event.pointerId);
        } catch (error) {
          /* Pointer already gone: the drag still works without capture */
        }
      }
      drag.dx = dx;
      track.style.transform = `translateX(${drag.base + dx}px)`;
    });

    const endDrag = (event) => {
      if (event.pointerType === 'touch') releaseTouch();
      if (!drag || event.pointerId !== drag.id) return;
      const { isActive, dx } = drag;
      drag = null;
      if (!isActive) return;
      viewport.classList.remove('is-dragging');
      suppressClick = true;
      window.setTimeout(() => { suppressClick = false; }, 0);
      if (dx <= -DRAG_THRESHOLD) {
        goTo(position + 1);
      } else if (dx >= DRAG_THRESHOLD) {
        goTo(position - 1);
      } else {
        goTo(position); /* snap back */
      }
      scheduleAutoplay();
    };
    viewport.addEventListener('pointerup', endDrag);
    viewport.addEventListener('pointercancel', endDrag);

    /* A drag that ends on a "Read more" must not toggle it */
    viewport.addEventListener('click', (event) => {
      if (!suppressClick) return;
      event.preventDefault();
      event.stopPropagation();
    }, true);

    /* "Read more": only shown when a review is longer than its 6-line clamp */
    const updateReadMore = () => {
      allCards().forEach((card) => {
        const text = card.querySelector('.review-card__text p');
        const button = card.querySelector('.review-card__more');
        if (!text || !button || card.classList.contains('is-expanded')) return;
        button.hidden = text.scrollHeight <= text.clientHeight + 1;
      });
    };

    track.addEventListener('click', (event) => {
      const button = event.target.closest('.review-card__more');
      if (!button) return;
      const card = button.closest('.review-card');
      const index = realCards.indexOf(card);
      const isExpanded = card.classList.toggle('is-expanded');
      button.setAttribute('aria-expanded', String(isExpanded));
      button.textContent = isExpanded ? 'Read less' : 'Read more';
      /* Keep its clones in step, so a loop never shows a different state */
      track.querySelectorAll(`[data-clone-of="${index}"]`).forEach((clone) => {
        clone.classList.toggle('is-expanded', isExpanded);
        const cloneButton = clone.querySelector('.review-card__more');
        if (cloneButton) cloneButton.textContent = button.textContent;
      });
      /* Paused while any review is open; a fresh 4s once all are closed */
      if (isExpanded) {
        stopAutoplay();
      } else {
        scheduleAutoplay();
      }
    });

    /* Off-screen */
    if ('IntersectionObserver' in window) {
      new IntersectionObserver((entries) => {
        entries.forEach((entry) => setHold('offscreen', !entry.isIntersecting));
      }).observe(root);
    }

    /* Hidden browser tab */
    document.addEventListener('visibilitychange', () => setHold('hidden', document.hidden));
    if (document.hidden) holds.add('hidden');

    /* Resize (debounced): re-measure and stay on the same review */
    let resizeTimer = null;
    const refresh = () => {
      normalise();
      setTransform(false);
      updateReadMore();
    };
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(refresh, 150);
    };
    if ('ResizeObserver' in window) {
      new ResizeObserver(onResize).observe(viewport);
    } else {
      window.addEventListener('resize', onResize);
    }

    renderDots();
    refresh();
    updateAutoplay();
  };

  const initCarousels = () => {
    document.querySelectorAll('[data-carousel]').forEach(setupCarousel);
  };

  /* Booking form: validation, Apps Script POST, honest success/failure.
     Never shows success unless the endpoint actually accepted the request. */
  const initBookingForm = () => {
    const form = document.querySelector('[data-booking-form]');
    if (!form) return;

    const fields = {
      name: form.elements.namedItem('name'),
      phone: form.elements.namedItem('phone'),
      concern: form.elements.namedItem('concern'),
      duration: form.elements.namedItem('concern_duration'),
      honeypot: form.elements.namedItem('website'),
    };
    const submitButton = form.querySelector('[type="submit"]');
    const alertBox = form.querySelector('.booking-form__alert');
    const submitLabel = submitButton.innerHTML;
    const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'];
    const REQUEST_TIMEOUT = 15000;
    let hasTriedSubmit = false;

    /* Indian mobile: 10 digits starting 6–9, optional +91 / 91 / 0 prefix */
    const normalisePhone = (value) => {
      const match = value.replace(/[\s-]/g, '').match(/^(?:\+91|91|0)?([6-9]\d{9})$/);
      return match ? match[1] : '';
    };

    const validators = {
      name: () => fields.name.value.trim() !== '',
      phone: () => normalisePhone(fields.phone.value) !== '',
      concern: () => fields.concern.value !== '',
      duration: () => fields.duration.value !== '',
    };

    const setFieldState = (key, isValid) => {
      const control = fields[key];
      const error = document.getElementById(control.getAttribute('aria-describedby'));
      control.classList.toggle('is-invalid', !isValid);
      if (isValid) {
        control.removeAttribute('aria-invalid');
      } else {
        control.setAttribute('aria-invalid', 'true');
      }
      if (error) error.hidden = isValid;
    };

    const validateField = (key) => {
      const isValid = validators[key]();
      setFieldState(key, isValid);
      return isValid;
    };

    Object.keys(validators).forEach((key) => {
      const control = fields[key];
      /* Check on blur once the visitor has typed or tried to submit;
         clear the error live as soon as the value becomes valid. */
      control.addEventListener('blur', () => {
        if (hasTriedSubmit || control.value !== '') validateField(key);
      });
      const liveEvent = control.tagName === 'SELECT' ? 'change' : 'input';
      control.addEventListener(liveEvent, () => {
        if (control.classList.contains('is-invalid')) validateField(key);
      });
    });

    const setSending = (isSending) => {
      submitButton.disabled = isSending;
      submitButton.innerHTML = isSending ? 'Sending…' : submitLabel;
    };

    const showFailure = () => {
      alertBox.hidden = false;
      setSending(false);
    };

    const buildPayload = () => {
      const query = new URLSearchParams(window.location.search);
      const payload = new URLSearchParams({
        name: fields.name.value.trim(),
        phone: normalisePhone(fields.phone.value),
        concern: fields.concern.value,
        concern_duration: fields.duration.value,
        page_url: window.location.href,
        submitted_at: new Date().toISOString(),
        website: fields.honeypot ? fields.honeypot.value : '',
      });
      UTM_KEYS.forEach((key) => payload.append(key, query.get(key) || ''));
      return payload;
    };

    const showSuccess = (concern, concernDuration) => {
      const message = document.createElement('div');
      message.className = 'booking-success';
      message.setAttribute('role', 'status');
      message.tabIndex = -1;
      message.innerHTML = '<h3 class="booking-success__title">Thank you!</h3>'
        + '<p class="booking-success__text">We\u2019ve received your request. Our team will call you to confirm your appointment.</p>';
      /* Same height as the form, so the panel (and page) doesn't jump */
      message.style.minHeight = `${form.offsetHeight}px`;
      form.replaceWith(message);
      message.focus();

      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({ event: 'appointment_form_submit', concern, concern_duration: concernDuration });
    };

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      hasTriedSubmit = true;
      alertBox.hidden = true;

      const results = Object.keys(validators).map(validateField);
      if (results.includes(false)) {
        const firstInvalid = form.querySelector('.is-invalid');
        if (firstInvalid) firstInvalid.focus();
        return;
      }

      /* Bots fill the hidden field: drop the submission silently */
      if (fields.honeypot && fields.honeypot.value !== '') return;

      if (!BOOKING_ENDPOINT) {
        console.warn('BOOKING_ENDPOINT is not set');
        showFailure();
        return;
      }

      /* The button stays disabled for the whole request, so a second
         submit can't fire while the first one is in flight. */
      setSending(true);
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
      try {
        /* A URLSearchParams body with no custom headers is a simple request,
           so there is no CORS preflight. Apps Script answers with a 302 that
           fetch follows to the JSON; the response stays readable (no no-cors). */
        const response = await fetch(BOOKING_ENDPOINT, {
          method: 'POST',
          body: buildPayload(),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const result = await response.json();
        if (!result || result.ok !== true) throw new Error(`Rejected: ${(result && result.error) || 'unknown'}`);
        showSuccess(fields.concern.value, fields.duration.value);
      } catch (error) {
        /* Network failure, timeout, non-OK response, unparseable body or
           ok:false: the visitor sees the error, keeps what they typed and
           can try again. */
        showFailure();
      } finally {
        window.clearTimeout(timeoutId);
      }
    });
  };

  /* In-page links to #book and #treatments: smooth scroll (instant with
     reduced motion), landing under the header via scroll-margin-top, then
     focus without a second jump. Not on page load. */
  const initSectionLinks = () => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const destinations = {
      '#book': () => document.querySelector('#book #booking-name'),
      '#treatments': () => {
        const heading = document.getElementById('treatments-title');
        if (heading && !heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        return heading;
      },
    };

    Object.entries(destinations).forEach(([hash, getFocusTarget]) => {
      const target = document.querySelector(hash);
      if (!target) return;

      const focusTarget = () => {
        const element = getFocusTarget();
        if (element) element.focus({ preventScroll: true });
      };

      document.querySelectorAll(`a[href="${hash}"]`).forEach((link) => {
        link.addEventListener('click', (event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          if (window.location.hash !== hash) history.pushState(null, '', hash);

          if (reduceMotion.matches) {
            target.scrollIntoView({ behavior: 'auto', block: 'start' });
            focusTarget();
            return;
          }

          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          /* Focus once scrolling stops; a timer covers browsers without scrollend */
          let isDone = false;
          const finish = () => {
            if (isDone) return;
            isDone = true;
            window.removeEventListener('scrollend', finish);
            focusTarget();
          };
          window.addEventListener('scrollend', finish, { once: true });
          window.setTimeout(finish, 1200);
        });
      });
    });
  };

  /* Contact clicks for GTM/GA4: call_click (every tel: link), whatsapp_click
     (every wa.me link) and directions_click (Get Directions). One delegated
     listener, so links added later are covered too. Form tracking is separate. */
  const initClickTracking = () => {
    const getEventName = (link) => {
      const href = link.getAttribute('href') || '';
      if (href.startsWith('tel:')) return 'call_click';
      if (/^https:\/\/wa\.me\//.test(href)) return 'whatsapp_click';
      if (link.dataset.track === 'directions') return 'directions_click';
      return '';
    };

    document.addEventListener('click', (event) => {
      const link = event.target.closest('a[href]');
      if (!link) return;
      const eventName = getEventName(link);
      if (!eventName) return;
      const section = link.closest('section[id], header, footer');
      window.dataLayer = window.dataLayer || [];
      window.dataLayer.push({
        event: eventName,
        link_url: link.href,
        click_location: section ? (section.id || section.tagName.toLowerCase()) : '',
      });
    });
  };

  initHeaderScroll();
  initSectionLinks();
  initClickTracking();
  initReveal();
  initScrollers();
  initCarousels();
  initBookingForm();
})();
