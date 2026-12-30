(() => {
  'use strict';
  if (!window.IntersectionObserver || !window.ResizeObserver) {
    document.getElementById('loader')?.remove();
    const s = document.querySelector('[data-orbit=woods] picture');
    if (s) s.hidden = false;
    return;
  }

  const TURN = Math.PI * 2;
  const SCROLL = TURN; // the whole page is one turn around the hiker
  const DRIFT = 0.085; // radians a second while idle: slow, visible 3D orbit (~74s per full turn)
  const FOLLOW = 7; // how closely the woods follow the scroll, 1/s
  const FASTEST = 3; // radians a second, however far a link jumps

  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const ease = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const motion = matchMedia('(prefers-reduced-motion: reduce)');

  // The woods bring a small engine of their own. The whole one is for the radio, and for the woods when theirs is missing.
  const engines = {};
  function engine(file, name) {
    return engines[file] ??= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = `radio/${file}.min.js?v=20261230-6`;
      script.onload = () => window[name] ? resolve(window[name]) : reject(new Error(`${file} did not start`));
      script.onerror = () => reject(new Error(`${file} did not load`));
      document.head.append(script);
    });
  }
  const whole = () => engine('engine', 'RadioEngine');

  // Opening screen progress: wired to real startup steps and always dismisses on ready, fallback, skip, or timeout.
  const loaderEl = document.getElementById('loader');
  const loaderBar = document.getElementById('loader-bar');
  const loaderPct = document.getElementById('loader-pct');
  const loaderStep = document.getElementById('loader-step');
  const loaderSkip = document.getElementById('loader-skip');
  const loaderTrack = loaderEl?.querySelector('[role="progressbar"]');
  let loaderGone = false, loaderMax = 10;
  function setLoad(pct, text) {
    if (!loaderEl || loaderGone) return;
    loaderMax = Math.max(loaderMax, Math.min(100, Math.round(pct)));
    if (loaderBar) loaderBar.style.transform = `scaleX(${loaderMax / 100})`;
    if (loaderPct) loaderPct.textContent = `${loaderMax}%`;
    if (loaderTrack) loaderTrack.setAttribute('aria-valuenow', String(loaderMax));
    if (text && loaderStep) loaderStep.textContent = text;
  }
  function closeLoader(revealStill) {
    if (!loaderEl || loaderGone) return;
    loaderGone = true;
    clearTimeout(skipTimer);
    clearTimeout(guardTimer);
    if (revealStill) {
      const still = document.querySelector('[data-orbit=woods] picture');
      const canvas = document.querySelector('[data-orbit=woods] canvas');
      if (still && canvas?.hidden) still.hidden = false;
    }
    loaderEl.classList.add('done');
    const finish = () => { loaderEl.hidden = true; };
    if (motion.matches) finish();
    else setTimeout(finish, 280);
  }
  const skipTimer = loaderSkip ? setTimeout(() => { if (!loaderGone) loaderSkip.hidden = false; }, 2800) : 0;
  const guardTimer = loaderEl ? setTimeout(() => closeLoader(true), 12000) : 0;
  loaderSkip?.addEventListener('click', () => closeLoader(true));

  // Long work is done in short stretches, so that the page can scroll and answer in between.
  function stretches(most = 8) {
    let since = performance.now(), go;
    const bell = new MessageChannel(); // unlike a timeout it is never held back
    bell.port1.onmessage = () => go();
    return async () => {
      if (performance.now() - since < most) return;
      await (window.scheduler?.yield ? window.scheduler.yield() : new Promise(next => {
        go = next;
        bell.port2.postMessage(0);
      }));
      since = performance.now();
    };
  }

  // The graphics card behind a canvas. Asking for one is slow, so the first question is the one that mostly fits.
  function open(canvas, alpha) {
    const ask = (antialias, rest) => canvas.getContext('webgl2', { alpha, antialias, ...rest });
    const linux = /linux/i.test(navigator.userAgent) && !/android/i.test(navigator.userAgent);
    let smooth = !linux, gl = smooth && ask(true, { failIfMajorPerformanceCaveat: true });
    if (!gl) {
      smooth = false;
      gl = ask(false);
    }
    if (!gl) return {};
    const info = gl.getExtension('WEBGL_debug_renderer_info'), card = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '';
    // Without a graphics card smooth edges take more than half the time, so there they stay plain.
    const plain = /swiftshader|llvmpipe|basic render/i.test(card), lossy = /nvidia.*opengl/i.test(card);
    if (smooth === (plain || lossy)) {
      // A canvas keeps the context it was given first, so a copy takes its place.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      const copy = canvas.cloneNode();
      canvas.replaceWith(copy);
      canvas = copy;
      gl = ask(!smooth);
    }
    return { canvas, gl, plain, lossy };
  }

  // NVIDIA's OpenGL driver now and then leaves out a whole shape while it smooths the edges of a canvas,
  // but not in a buffer of our own. So the engine draws into one as if it were the canvas, and `show` copies the picture over.
  function buffered(gl) {
    const own = gl.createFramebuffer(), bind = gl.bindFramebuffer.bind(gl), aim = gl.drawBuffers.bind(gl);
    const parts = [
      [gl.COLOR_ATTACHMENT0, gl.getContextAttributes().alpha ? gl.RGBA8 : gl.RGB8],
      [gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24],
    ].map(part => [gl.createRenderbuffer(), ...part]);
    let width, height;
    gl.bindFramebuffer = (target, buffer) => bind(target, buffer ?? own);
    gl.drawBuffers = list => aim(list[0] === gl.BACK ? [gl.COLOR_ATTACHMENT0] : list);
    return {
      fit() {
        if (width === gl.drawingBufferWidth && height === gl.drawingBufferHeight) return;
        width = gl.drawingBufferWidth;
        height = gl.drawingBufferHeight;
        bind(gl.FRAMEBUFFER, own);
        for (const [buffer, place, format] of parts) {
          gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
          gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, format, width, height);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, place, gl.RENDERBUFFER, buffer);
        }
      },
      show() {
        bind(gl.DRAW_FRAMEBUFFER, null);
        gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        bind(gl.FRAMEBUFFER, own);
      },
    };
  }

  // One 3D view over its still. It loads when it is nearly needed, draws only while it can be seen,
  // and without WebGL it leaves the still where it is.
  function stage(frame, { engine, make, alpha, after, eager = false, track = false, buttons, bind, fit, step, pose }) {
    let canvas = frame.querySelector('canvas');
    const still = frame.querySelector('picture') ?? frame.querySelector('img');
    const events = new AbortController();
    const on = (node, name, fn) => node?.addEventListener(name, fn, { signal: events.signal });
    let intervals = [], spent = 0, calm = 0, slow, raised = false, tuned = false, paced = false;
    let active = eager, disposed = false, ready = false, warming = false, bound = false; // bound: nothing is drawn before the controls are in place
    let scene, renderer, buffer, view, request, previous, busy = 0;
    let width, height, density, sharpest = 2;
    let settle;
    const settled = new Promise(resolve => settle = resolve);

    function release() {
      const resources = new Set();
      scene?.traverse((object) => {
        if (object.geometry) resources.add(object.geometry);
        if (object.shadow) resources.add(object.shadow);
        if (!object.material) return;
        for (const material of [object.material].flat()) {
          resources.add(material);
          for (const item of Object.values(material)) if (item?.isTexture) resources.add(item);
        }
      });
      for (const item of resources) item.dispose();
      view?.dispose?.();
      renderer?.dispose();
    }
    function stop() {
      cancelAnimationFrame(request);
      previous = request = undefined;
    }
    function fallback(error) {
      if (disposed) return;
      disposed = true;
      near.disconnect();
      observer.disconnect();
      sizes.disconnect();
      events.abort();
      stop();
      canvas.hidden = true;
      still.hidden = false;
      buttons.forEach(button => button.hidden = true);
      if (track) closeLoader(true);
      if (!warming) release();
      if (error) console.warn('3D preview unavailable:', error);
      settle();
    }

    function schedule() {
      if (bound && active && !document.hidden && !disposed && !request) request = requestAnimationFrame(draw);
    }
    function render() {
      buffer?.fit();
      renderer.render(scene, view.camera);
      buffer?.show();
    }
    function paint() {
      pose(view);
      render();
    }
    function reveal() {
      if (ready || !density) return;
      ready = true;
      canvas.hidden = false;
      still.hidden = true;
      buttons.forEach(button => button.hidden = false);
      if (track) {
        setLoad(100, 'Entering clearing');
        closeLoader(false);
      }
      settle();
    }
    function draw(now) {
      request = undefined;
      if (disposed || !active || document.hidden) return;
      if (busy === 1 && now - previous < 12) return schedule(); // the slow drift needs no more than 60 frames a second
      const passed = previous ? now - previous : 0;
      previous = now;
      if (ready && passed) pace(passed);
      busy = step(Math.min(passed / 1000, 0.2));
      paint();
      if (busy) schedule();
      else previous = undefined;
    }
    // A graphics card that cannot keep up gets fewer pixels instead of fewer frames. They come back when it was only busy
    // for a moment, and when fewer did not help: a phone that saves power shows 30 frames a second, however small they are.
    function pace(passed) {
      if (tuned) return;
      intervals.push(passed);
      spent += passed;
      if (spent < 750 || intervals.length < 5) return;
      const middle = intervals.sort((a, b) => a - b)[intervals.length >> 1];
      intervals = [];
      spent = 0;
      const settling = !paced && middle < 120; // the page itself is still busy with its start
      paced = true;
      if (settling) return;
      if (middle > 25) {
        slow ??= middle;
        if (density > 0.7) {
          tuned = raised && calm < 4; // slow again right after more pixels: that many are too many
          sharpest = Math.max(0.7, Math.min(density * 0.78, Math.max(1, density * Math.sqrt(20 / middle)))); // far too slow: a longer step, but not past one pixel each
        } else if (middle > slow * 0.85) {
          tuned = true;
          sharpest = 2;
        }
        calm = 0;
        raised = false;
      } else {
        slow = undefined;
        calm = middle < 21 ? calm + 1 : 0;
        if (calm < 8 || sharpest === 2 || density < sharpest) return;
        sharpest = Math.min(2, density / 0.78);
        calm = 0;
        raised = true;
      }
      resize();
    }
    function resize() {
      if (!bound || disposed) return;
      const { clientWidth: w, clientHeight: h } = frame;
      if (!w || !h) return;
      // Cap high-DPI fill rate at 2.2M pixels so Retina laptops and phones stay crisp at 60 fps instead of overheating.
      const area = w * h, ratio = Math.min(sharpest, window.devicePixelRatio || 1, Math.max(Math.sqrt(2.2e6 / area), Math.min(1, Math.sqrt(3.2e6 / area))));
      if (w === width && h === height && ratio === density) return;
      width = w;
      height = h;
      density = ratio;
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
      fit(view, w, h);
      paint(); // a resized canvas starts out empty
      reveal();
      schedule();
    }
    async function mount() {
      try {
        await after;
        if (track) setLoad(18, 'Loading 3D engine & print sheets');
        const making = make(), parts = Promise.all([engine(), making]);
        parts.catch(() => {}); // heard of below
        // Asking for the card holds the page, so whatever can work beside it starts first, unless it is still on its way.
        await Promise.race([making.then(build => build.begun, () => {}), new Promise(resolve => setTimeout(resolve, 200))]);
        if (disposed) return;
        if (track) setLoad(34, 'Opening WebGL2 graphics');
        const found = open(canvas, alpha), { gl, plain } = found;
        if (!gl) return fallback();
        canvas = found.canvas;
        if (found.lossy) buffer = buffered(gl);
        if (plain) {
          sharpest = 0.7;
          tuned = true;
        }
        on(canvas, 'webglcontextlost', () => fallback());
        if (track) setLoad(52, 'Carving 3D woodcut clearing');
        const [T, build] = await parts;
        if (disposed) return;
        renderer = new T.WebGLRenderer({ canvas, context: gl, alpha });
        renderer.debug.checkShaderErrors = false; // every question about a shader holds the page until the card has answered
        scene = new T.Scene();
        if (track) setLoad(66, 'Assembling 3D clearing');
        view = await build(T, scene, renderer, { breathe: stretches(), smooth: !plain });
        if (disposed) return release();
        warming = true;
        if (track) setLoad(84, 'Compiling woodcut shaders');
        // Where the browser compiles shaders off the main thread, let it finish behind the loader (bounded so no driver stalls).
        if (renderer.extensions.has('KHR_parallel_shader_compile')) {
          await Promise.race([renderer.compileAsync(scene, view.camera), new Promise(resolve => setTimeout(resolve, 3000))]);
        }
        warming = false;
        if (disposed) return release();
        if (gl.isContextLost()) return fallback();
        if (track) setLoad(94, 'Drawing first frame');
        bind({ canvas, on, schedule });
        bound = true;
        resize();
        sizes.observe(frame);
      } catch (error) {
        warming = false;
        fallback(error);
      }
    }
    function update() {
      if (!active || document.hidden) return stop();
      resize();
      schedule();
    }
    const sizes = new ResizeObserver(resize);
    const observer = new IntersectionObserver(entries => {
      active = entries[entries.length - 1].isIntersecting;
      update();
    });
    // It is set up a screen and a half ahead, so that the short pause this takes falls into the reading and not into the view.
    const near = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      near.disconnect();
      mount();
    }, { rootMargin: '150% 0px' });
    observer.observe(frame);
    if (eager) mount();
    else near.observe(frame);
    on(document, 'visibilitychange', update);
    on(window, 'resize', resize);
    on(window, 'pagehide', e => e.persisted ? stop() : fallback());
    on(window, 'pageshow', update);
    return settled;
  }

  // Turning a view by hand: dragging, and the run-out after letting go.
  function hand({ canvas, on, schedule }, { turn, tilt, held }) {
    let drag, speed = 0, lift = 0;
    on(canvas, 'mousedown', e => e.preventDefault()); // a click leaves the arrow keys to the page
    on(canvas, 'pointerdown', e => {
      if (!e.isPrimary || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      drag = e;
      speed = lift = 0;
      held();
    });
    on(canvas, 'pointermove', e => {
      if (!drag || drag.pointerId !== e.pointerId) return;
      const dx = (drag.clientX - e.clientX) * 5 / canvas.clientWidth;
      const dy = (e.clientY - drag.clientY) * 2 / canvas.clientHeight;
      const ms = Math.max(16, e.timeStamp - drag.timeStamp);
      speed = clamp(dx * 700 / ms, -3, 3);
      lift = clamp(dy * 500 / ms, -1, 1);
      turn(dx);
      tilt(dy);
      drag = e;
      schedule();
    });
    on(canvas, 'lostpointercapture', e => {
      if (e.pointerId !== drag?.pointerId) return;
      if (e.timeStamp - drag.timeStamp > 90 || motion.matches) speed = lift = 0;
      drag = null;
      held();
      schedule();
    });
    return {
      get holding() { return Boolean(drag); },
      get coasting() { return Math.abs(speed) + Math.abs(lift) > 0.004; },
      stop() { speed = lift = 0; },
      coast(dt) {
        if (drag) return;
        const decay = Math.exp(-6 * dt);
        turn(speed * (1 - decay) / 6);
        tilt(lift * (1 - decay) / 6);
        speed *= decay;
        lift *= decay;
      },
    };
  }

  function label(button, playing, still, what) {
    const word = playing ? 'Pause' : still;
    button.querySelector('span').textContent = word;
    button.classList.toggle('stopped', !playing);
    button.setAttribute('aria-label', `${word} ${what}`);
  }

  /* the woods behind the page */
  function woods(frame) {
    const page = document.documentElement;
    const header = document.querySelector('header');
    const dock = document.querySelector('.dock');
    const toggle = dock.querySelector('[data-spin]');
    const pulses = [...document.querySelectorAll('[data-pulse]')];
    const panels = [...document.querySelectorAll('.panel')];
    const chapters = [...document.querySelectorAll('.chapter')];
    // Kept, not asked for in every frame: that can swallow the browser's news that the setting has changed.
    let reduced = motion.matches;
    let playing = !reduced, time = 0, age = 10, hover = 0, target = 0;
    let flow = 0, rush = 0, reach = 1; // how far down the page the woods have turned, how fast, and where the page ends
    let roam = 0, pitch = 0, homing = false; // turned by hand and by the slow drift
    let rest = 0.25, cruise = 0; // start the slow orbit almost right away
    let grip, wide = 1, high = 1, boxes = [], columns = [], covered = 0, spot;

    const tilt = (delta) => pitch = clamp(pitch + delta, -0.13, 0.16);

    // Where everything lies on the page. Read once per layout, so that scrolling reads nothing.
    function measure() {
      const top = window.scrollY;
      const box = (node) => {
        const r = node.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top + top, bottom: r.bottom + top };
      };
      wide = page.clientWidth;
      high = frame.clientHeight; // as if a phone's address bar were gone, so that nothing jumps when it goes
      reach = Math.max(1, page.scrollHeight - high);
      boxes = panels.map(box);
      columns = chapters.map((chapter) => {
        const { left, right, ...rows } = box(chapter);
        const shift = right < wide * 0.75 ? right / wide / 2 : left > wide * 0.25 ? (left / wide - 1) / 2 : 0;
        return { ...rows, shift, last: chapter.hasAttribute('data-last') };
      });
      spot = dock.getBoundingClientRect();
      look();
    }
    // The controls make way for whatever scrolls under them, and hidden woods stop drifting.
    function look() {
      const top = window.scrollY;
      let area = 0, under = false;
      for (const box of boxes) {
        const a = box.top - top, b = box.bottom - top;
        area += Math.max(0, Math.min(b, high) - Math.max(a, 0)) * (box.right - box.left);
        under ||= a < spot.bottom + 8 && b > spot.top - 8 && box.left < spot.right + 4 && box.right > spot.left - 4;
      }
      covered = area / (wide * high);
      dock.classList.toggle('away', under && !dock.querySelector(':focus-visible'));
    }
    // Beside a column of text the hiker stands in the middle of what it leaves open.
    function aside() {
      const home = ease(0.9, 0.995, flow / reach); // the last picture is the first one again
      let sum = 0;
      for (const { top, bottom, shift, last } of columns) {
        const here = ease(top - high, top - high * 0.35, flow) * (last ? 1 - home : 1 - ease(bottom - high * 0.65, bottom, flow));
        sum += shift * here;
      }
      return sum;
    }
    // Reduced motion: one still view per chapter instead of a turn.
    function chapter() {
      let place = 0;
      for (const { top, last } of columns) if (window.scrollY > top - high * 0.7) place = last ? reach : top - high * 0.09;
      return place;
    }

    function playback(value) {
      playing = value;
      grip.stop();
      label(toggle, playing, 'Spiral', 'forest orbit');
      toggle.dispatchEvent(new CustomEvent('playback', { bubbles: true, detail: playing }));
    }

    return stage(frame, {
      alpha: false,
      eager: true,
      track: true,
      engine: () => engine('engine-woods', 'WoodsEngine').catch(whole),
      buttons: [toggle, ...pulses],
      make: () => import('./camp-relay.js?v=20261230-6').then(module => module.clearing),
      fit: (view, w, h) => {
        measure();
        view.resize(w / h, header.offsetHeight / h, parseFloat(getComputedStyle(frame).minHeight) / h || 1);
      },
      bind(tools) {
        const { canvas, on, schedule } = tools;
        grip = hand(tools, {
          turn: delta => roam += delta,
          tilt,
          held() {
            rest = 2;
            homing = false;
          },
        });
        reduced = motion.matches;
        playback(!reduced);
        on(toggle, 'click', () => {
          playback(!playing);
          schedule();
        });
        on(motion, 'change', e => {
          reduced = e.matches;
          playback(!reduced);
          schedule();
        });
        for (const button of pulses) on(button, 'click', () => {
          if (!reduced || playing) age = 0;
          else { // one still ring, then none
            age = 1.1;
            setTimeout(() => {
              age = 10;
              schedule();
            }, 1800);
          }
          schedule();
        });
        on(window, 'scroll', () => {
          look();
          rest = Math.max(rest, 0.45);
          schedule();
        });
        on(window, 'pointermove', e => {
          if (e.pointerType === 'mouse') target = e.clientX * 2 / wide - 1; // the listener turns its head a little
        });
        on(page, 'pointerleave', () => target = 0);
        on(dock, 'focusout', look);
        on(window, 'resize', measure); // the address bar moves the controls
        on(canvas, 'keydown', e => {
          if (e.key === 'ArrowRight') roam += Math.PI / 12;
          else if (e.key === 'ArrowLeft') roam -= Math.PI / 12;
          else if (e.key === 'Home') homing = true;
          else return; // up, down and space scroll, and scrolling turns the woods
          e.preventDefault();
          if (e.key !== 'Home') homing = false;
          rest = 3;
          grip.stop();
          schedule();
        });
        on(document, 'keydown', e => { // Home on the page scrolls up, and the woods go back with it
          if (e.key !== 'Home' || e.defaultPrevented || e.target.closest('input, select, textarea, dialog')) return;
          homing = true;
          schedule();
        });
        const layout = new ResizeObserver(() => {
          measure();
          schedule();
        });
        layout.observe(document.querySelector('main'));
        layout.observe(dock); // its buttons appear with the first frame
      },
      // Returns 2 while something the visitor did is still moving, 1 for the slow drift, 0 when nothing moves.
      step(dt) {
        const calm = reduced && !playing, before = flow;
        const goal = clamp(calm ? chapter() : window.scrollY, 0, reach);
        if (calm) {
          flow = goal;
          rush = 0;
        } else if (dt) {
          // A critically damped spring: wheel notches melt into one glide.
          const gap = flow - goal, pull = (rush + FOLLOW * gap) * dt, decay = Math.exp(-FOLLOW * dt);
          const most = FASTEST * reach / SCROLL * dt;
          const moved = clamp(goal + (gap + pull) * decay - before, -most, most);
          rush = Math.abs(moved) === most ? moved / dt : (rush - FOLLOW * pull) * decay;
          flow = before + moved;
          if (Math.abs(flow - goal) < 0.2 && Math.abs(rush) < 3) {
            flow = goal;
            rush = 0;
          }
        }
        const awake = playing && covered < 0.94;
        if (!grip.holding) {
          if (homing) {
            const left = calm ? 0 : Math.exp(-5 * dt);
            roam *= left;
            pitch *= left;
            if (Math.abs(roam) + Math.abs(pitch) < 0.0005) {
              roam = pitch = 0;
              homing = false;
            }
          } else {
            grip.coast(dt);
            // Scrolling takes back a third of what drifting and dragging added, so every chapter keeps its view.
            roam -= clamp(roam * 1.2, -0.35, 0.35) * Math.abs(flow - before) * SCROLL / reach;
          }
          if (awake) {
            rest = Math.max(0, rest - dt);
            cruise += ((rest ? 0 : 1) - cruise) * (1 - Math.exp(-2.4 * dt)); // ease in and out of the drift
            roam += DRIFT * cruise * dt;
            if (!homing) pitch *= Math.exp(-0.3 * cruise * dt);
          }
        }
        roam -= TURN * Math.round(roam / TURN);
        if (awake) {
          time += dt;
          hover += (target - hover) * (1 - Math.exp(-2.5 * dt));
        }
        const ringing = age < 4 && !calm;
        if (ringing) age += dt;
        return grip.holding || grip.coasting || homing || flow !== goal || ringing ? 2 : awake ? 1 : 0;
      },
      pose(view) {
        view.pose(view.turn + flow / reach * SCROLL + roam + hover * 0.034, pitch, time, hover, age, aside());
      },
    });
  }

  /* the field radio on its card */
  async function receiver(T, scene, renderer) {
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 2);
    const { scene: model } = await new T.GLTFLoader().loadAsync('radio/camp-radio.glb');
    scene.add(model);
    const light = new T.DirectionalLight(0xfff1d8, 1.12);
    light.position.set(-2, 4, 3);
    scene.add(light, new T.HemisphereLight(0xfff8ed, 0xe1c5ad, 0.6));
    const room = new T.RoomEnvironment();
    const pmrem = new T.PMREMGenerator(renderer);
    const env = pmrem.fromScene(room, 0.039);
    scene.environment = env.texture;
    scene.environmentIntensity = 0.62;
    room.dispose();
    pmrem.dispose();
    return {
      camera,
      dispose: () => env.dispose(),
      resize(aspect) {
        camera.top = 0.159 * Math.max(1, 1 / aspect);
        camera.bottom = -camera.top;
        camera.right = camera.top * aspect;
        camera.left = -camera.right;
        camera.updateProjectionMatrix();
      },
      pose(yaw, pitch) {
        const angle = yaw + 0.47;
        const tilt = pitch + 0.26 + 0.08 * Math.sin(yaw * 2);
        // The antenna is 0.1695 m from the pivot. Pull back at steep angles
        // using the model's vertical and horizontal extents plus a 6 mm margin.
        const extent = 0.123 * Math.cos(tilt) + 0.132 * Math.abs(Math.sin(tilt));
        const zoom = 0.159 / Math.max(0.159, Math.min(0.17, extent) + 0.006);
        if (camera.zoom !== zoom) {
          camera.zoom = zoom;
          camera.updateProjectionMatrix();
        }
        const r = 0.72 * Math.cos(tilt);
        camera.position.set(0.003 + Math.sin(angle) * r, 0.115 + 0.72 * Math.sin(tilt), Math.cos(angle) * r);
        camera.lookAt(0.003, 0.115, 0);
      },
    };
  }
  function radio(root, after) {
    const toggle = root.querySelector('[data-spin]');
    let playing = !motion.matches, yaw = 0, pitch = 0, cruise = 0, rest = 0, grip;
    const tilt = (delta) => pitch = clamp(pitch + delta, -1.45, 1.02);
    function playback(value) {
      playing = value;
      grip.stop();
      label(toggle, playing, 'Spin', 'radio rotation');
    }
    return stage(root.querySelector('.viewport'), {
      alpha: true,
      after,
      engine: whole,
      buttons: root.querySelectorAll('button, .orbit-hint'),
      make: async () => receiver,
      fit: (view, w, h) => view.resize(w / h),
      bind(tools) {
        const { canvas, on, schedule } = tools;
        grip = hand(tools, { turn: delta => yaw += delta, tilt, held: () => rest = 3 });
        playback(!motion.matches);
        on(toggle, 'click', () => {
          playback(!playing);
          schedule();
        });
        on(motion, 'change', () => {
          playback(!motion.matches);
          schedule();
        });
        on(canvas, 'keydown', e => {
          switch (e.key) {
            case 'ArrowRight': yaw += Math.PI / 12; break;
            case 'ArrowLeft': yaw -= Math.PI / 12; break;
            case 'ArrowUp': tilt(0.12); break;
            case 'ArrowDown': tilt(-0.12); break;
            case 'Home': yaw = pitch = 0; break;
            default: return;
          }
          e.preventDefault();
          rest = 3;
          grip.stop();
          schedule();
        });
      },
      step(dt) {
        grip.coast(dt);
        if (playing && !grip.holding) {
          rest = Math.max(0, rest - dt);
          cruise += ((rest ? 0 : 1) - cruise) * (1 - Math.exp(-dt));
          yaw += 0.1 * cruise * dt; // radians a second
          pitch *= Math.exp(-0.3 * cruise * dt);
        }
        return grip.holding || grip.coasting ? 2 : playing ? 1 : 0;
      },
      pose: view => view.pose(yaw, pitch),
    });
  }

  const forest = woods(document.querySelector('[data-orbit=woods] .viewport'));
  radio(document.querySelector('[data-orbit=radio]'), forest); // the radio waits until the woods are up
})();
