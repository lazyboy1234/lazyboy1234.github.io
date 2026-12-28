// The poster and the download remain available without WebGL.
(() => {
  'use strict';
  const stage = document.getElementById('stage');
  const canvas = stage.querySelector('canvas');
  const poster = stage.querySelector('img');
  const options = document.getElementById('presets');
  const help = document.getElementById('help');

  function showPoster() {
    canvas.hidden = options.hidden = true;
    poster.hidden = false;
    document.getElementById('turn').hidden = true;
    help.textContent = 'Still view · 3D download available';
  }

  async function start() {
    const {
      Scene,
      OrthographicCamera,
      WebGLRenderer,
      PMREMGenerator,
      RoomEnvironment,
      DirectionalLight,
      HemisphereLight,
      GLTFLoader,
    } = window.RadioEngine;
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true });
    if (!gl) return showPoster();

    const renderer = new WebGLRenderer({ canvas, context: gl, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    const scene = new Scene();
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 2);
    const light = new DirectionalLight(0xfff1d8, 1.12);
    light.position.set(-2, 4, 3);
    scene.add(light, new HemisphereLight(0xfff8ed, 0xe1c5ad, 0.6));
    const studio = new RoomEnvironment();
    const pmrem = new PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(studio, 0.045).texture;
    scene.environmentIntensity = 0.62;
    studio.dispose();
    pmrem.dispose();
    const { scene: model } = await new GLTFLoader().loadAsync('camp-radio.glb');
    scene.add(model);

    let yaw = 27,
      pitch = 15;
    function draw() {
      const a = (yaw * Math.PI) / 180,
        b = (pitch * Math.PI) / 180;
      const ring = 0.72 * Math.cos(b);
      camera.position.set(0.003 + Math.sin(a) * ring, 0.115 + 0.72 * Math.sin(b), Math.cos(a) * ring);
      camera.lookAt(0.003, 0.115, 0);
      renderer.render(scene, camera);
    }
    function fit() {
      const width = stage.clientWidth,
        height = stage.clientHeight;
      if (!width || !height) return;
      // The antenna reaches 0.17 m from the orbit center at steep angles.
      const halfHeight = 0.175 * Math.max(1, height / width);
      camera.top = halfHeight;
      camera.bottom = -halfHeight;
      camera.right = (halfHeight * width) / height;
      camera.left = -camera.right;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      draw();
    }
    function orient(horizontal, vertical) {
      yaw = horizontal % 360;
      pitch = Math.min(80, Math.max(-80, vertical));
      draw();
    }
    let drag;
    canvas.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, yaw, pitch, id: e.pointerId };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (drag?.id !== e.pointerId) return;
      const gain = 300 / stage.clientWidth;
      orient(drag.yaw - (e.clientX - drag.x) * gain, drag.pitch + (e.clientY - drag.y) * gain);
    });
    canvas.addEventListener('lostpointercapture', () => {
      drag = null;
    });
    canvas.addEventListener('keydown', (e) => {
      switch (e.key) {
        case 'ArrowLeft':
          orient(yaw - 15, pitch);
          break;
        case 'ArrowRight':
          orient(yaw + 15, pitch);
          break;
        case 'ArrowUp':
          orient(yaw, pitch + 10);
          break;
        case 'ArrowDown':
          orient(yaw, pitch - 10);
          break;
        case 'Home':
          orient(27, 15);
          break;
        default:
          return;
      }
      e.preventDefault();
    });
    for (const button of options.querySelectorAll('button')) {
      const angle = Number(button.dataset.angle);
      button.onclick = () => orient(angle, angle === 27 ? 15 : 0);
    }
    const sizes = new ResizeObserver(fit);
    sizes.observe(stage);
    canvas.addEventListener('webglcontextlost', () => {
      sizes.disconnect();
      showPoster();
    });
    fit();
    if (gl.isContextLost()) return showPoster();
    poster.hidden = true;
    document.getElementById('turn').hidden = false;
    canvas.hidden = options.hidden = false;
    help.textContent = 'Drag or use arrow keys';
  }
  start().catch((error) => {
    console.warn('Radio viewer unavailable:', error);
    showPoster();
  });
})();
