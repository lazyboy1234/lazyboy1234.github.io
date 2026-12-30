(() => {
  'use strict';
  if (!window.IntersectionObserver || !window.ResizeObserver) return;

  // Both previews share a single lazy copy of the standalone viewer's engine.
  let dependency;
  function engine() {
    return dependency ??= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'radio/engine.min.js';
      script.onload = () => resolve(window.RadioEngine);
      script.onerror = reject;
      document.head.append(script);
    });
  }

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

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  function observe(root) {
    const woods = root.dataset.orbit === 'woods';
    const frame = root.querySelector('.viewport');
    const canvas = root.querySelector('canvas');
    const poster = root.querySelector('img');
    const toggle = root.querySelector('[data-spin]');
    const controls = root.querySelectorAll('button, .orbit-hint');
    const events = new AbortController();
    const on = (node, name, fn) => node?.addEventListener(name, fn, { signal: events.signal });
    let active = false, started = false, disposed = false, ready = false, warming = false, drawn = 0;
    let width, height, density;
    let scene, renderer, view, drag, request, previous;
    let yaw = 0, pitch = 0, time = 0, speed = 0, lift = 0, idle = woods ? 2.5 : 0; // the woods hold their first view for a moment
    let hover = 0, target = 0, pulse = -10, playing = !motion.matches;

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
      observer.disconnect();
      sizes.disconnect();
      events.abort();
      stop();
      canvas.hidden = true;
      poster.hidden = false;
      controls.forEach(item => item.hidden = true);
      if (!warming) release();
      if (error) console.warn('3D preview unavailable:', error);
    }

    function schedule() {
      if (view && active && !document.hidden && !disposed && !request) request = requestAnimationFrame(draw);
    }
    function tilt(delta) {
      pitch = Math.max(woods ? -0.13 : -1.45, Math.min(woods ? 0.16 : 1.02, pitch + delta));
    }
    function draw(now) {
      request = undefined;
      if (disposed || !active || document.hidden) return;
      const dt = previous ? Math.min((now - previous) / 1000, 0.065) : 0;
      previous = now;
      if (playing) {
        time += dt;
        idle = Math.max(0, idle - dt);
        if (!drag) {
          const decay = Math.exp(-6 * dt);
          yaw += speed * (1 - decay) / 6;
          tilt(lift * (1 - decay) / 6);
          speed *= decay;
          lift *= decay;
          const cruise = 1 - Math.min(1, idle);
          yaw += (woods ? 0.085 : 0.16) * cruise * dt;
          pitch *= Math.exp(-cruise * dt * 0.65);
        }
        hover += (target - hover) * (1 - Math.exp(-4 * dt));
      }
      view.pose(yaw + hover * 0.034, pitch, time, hover, time - pulse);
      renderer.render(scene, view.camera);
      if (!ready && ++drawn > 3) { // the first few still send the scene to the graphics card
        ready = true;
        canvas.hidden = false;
        poster.hidden = true;
        controls.forEach(item => item.hidden = false);
      }
      if (playing || !ready) schedule();
      else previous = undefined;
    }
    function resize() {
      if (!view || disposed) return;
      const { clientWidth: w, clientHeight: h } = frame;
      if (!w || !h) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      if (w === width && h === height && ratio === density) return;
      width = w;
      height = h;
      density = ratio;
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
      view.resize(w / h);
      schedule();
    }
    function playback(value) {
      playing = value;
      speed = lift = 0;
      const label = playing ? 'Pause' : woods ? 'Spiral' : 'Spin';
      toggle.textContent = label;
      toggle.classList.toggle('stopped', !playing);
      toggle.setAttribute('aria-label', label + (woods ? ' forest orbit' : ' radio rotation'));
      schedule();
    }
    function bind() {
      on(toggle, 'click', () => playback(!playing));
      on(motion, 'change', () => playback(!motion.matches));
      on(root.querySelector('[data-pulse]'), 'click', () => {
        pulse = playing ? time : time - 1.1;
        schedule();
      });
      on(canvas, 'pointerdown', e => {
        if (!e.isPrimary || e.button !== 0) return;
        canvas.setPointerCapture(e.pointerId);
        drag = e;
        idle = 3;
        speed = lift = target = 0;
      });
      on(canvas, 'pointermove', e => {
        if (!drag) {
          if (e.pointerType === 'mouse') target = e.offsetX * 2 / canvas.clientWidth - 1;
          return;
        }
        if (drag.pointerId !== e.pointerId) return;
        const dx = (drag.clientX - e.clientX) * 5 / canvas.clientWidth;
        const dy = (e.clientY - drag.clientY) * 2 / canvas.clientHeight;
        const ms = Math.max(16, e.timeStamp - drag.timeStamp);
        speed = Math.max(-3, Math.min(3, dx * 700 / ms));
        lift = Math.max(-1, Math.min(1, dy * 500 / ms));
        yaw += dx;
        tilt(dy);
        drag = e;
        schedule();
      });
      on(canvas, 'pointerleave', () => target = 0);
      on(canvas, 'lostpointercapture', e => {
        if (e.pointerId !== drag?.pointerId) return;
        if (e.timeStamp - drag.timeStamp > 90) speed = lift = 0;
        drag = null;
        idle = 3;
      });
      on(canvas, 'keydown', e => {
        switch (e.key) {
          case 'ArrowRight': yaw += Math.PI / 12; break;
          case 'ArrowLeft': yaw -= Math.PI / 12; break;
          case 'ArrowUp': tilt(0.12); break;
          case 'ArrowDown': tilt(-0.12); break;
          case 'Home': yaw = pitch = hover = target = time = 0; pulse = -10; break;
          default: return;
        }
        e.preventDefault();
        idle = 3;
        speed = lift = 0;
        schedule();
      });
    }
    async function mount() {
      started = true;
      try {
        const gl = canvas.getContext('webgl2', { alpha: !woods, antialias: true });
        if (!gl) return fallback();
        on(canvas, 'webglcontextlost', () => fallback());
        const [T, make] = await Promise.all([engine(), woods ? import('./camp-relay.js').then(m => m.clearing) : receiver]);
        if (disposed) return;
        renderer = new T.WebGLRenderer({ canvas, context: gl, alpha: !woods });
        scene = new T.Scene();
        view = await make(T, scene, renderer);
        if (disposed) return release();
        // Where the browser compiles shaders off the main thread, let it finish behind the poster.
        if (renderer.extensions.has('KHR_parallel_shader_compile')) {
          warming = true;
          await renderer.compileAsync(scene, view.camera);
          warming = false;
        }
        if (disposed) return release();
        if (gl.isContextLost()) return fallback();
        bind();
        playback(!motion.matches);
        resize();
        sizes.observe(frame);
      } catch (error) {
        warming = false;
        fallback(error);
      }
    }
    function update() {
      if (!active || document.hidden) return stop();
      if (!started) mount();
      else if (view) {
        resize();
        schedule();
      }
    }
    const sizes = new ResizeObserver(resize);
    const observer = new IntersectionObserver(entries => {
      active = entries[entries.length - 1].isIntersecting;
      update();
    });
    observer.observe(frame);
    on(document, 'visibilitychange', update);
    on(window, 'resize', resize);
    on(window, 'pagehide', e => e.persisted ? stop() : fallback());
    on(window, 'pageshow', update);
  }
  document.querySelectorAll('[data-orbit]').forEach(observe);
})();
