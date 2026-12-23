import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { DEFAULT_FACE, stepFace, targetFor, type Face, type Mood } from "./face";

type Props = { mood: Mood; /** real loudness 0..1 while listening or speaking, if known */ level?: () => number | undefined; className?: string };

const MOUTH_BARS = 11;

function glowTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,0.9)");
  grad.addColorStop(0.35, "rgba(255,255,255,0.25)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** The 3D robot head. Built from simple shapes, lit like a glossy toy, with glowing eyes and an LED mouth. */
export function Robot({ mood, level, className }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const moodRef = useRef<Mood>(mood);
  const levelRef = useRef(level);
  moodRef.current = mood;
  levelRef.current = level;

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25)); // sharper than this costs a lot of heat for little gain
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.8;
    renderer.setClearColor(0x060a13, 1);
    el.appendChild(renderer.domElement);
    renderer.domElement.style.cssText = "display:block;width:100%;height:100%";

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.25;

    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    camera.position.set(0, 0.35, 8.4);
    camera.lookAt(0, 0.1, 0);

    // lights
    scene.add(new THREE.HemisphereLight(0x9fb8ff, 0x0a0f1e, 0.25));
    const key = new THREE.DirectionalLight(0xffffff, 0.9); key.position.set(-3, 4, 5); scene.add(key);
    const rim = new THREE.DirectionalLight(0x4aa8ff, 1.1); rim.position.set(4, 2, -3); scene.add(rim);
    const faceLight = new THREE.PointLight(0x38e8ff, 2, 6); faceLight.position.set(0, 0.2, 3.2); scene.add(faceLight);

    const rig = new THREE.Group();
    scene.add(rig);

    const shell = new THREE.MeshPhysicalMaterial({ color: 0xc9d3e6, metalness: 0.35, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 });
    const dark = new THREE.MeshPhysicalMaterial({ color: 0x0c1220, metalness: 0.7, roughness: 0.35, clearcoat: 0.6 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x03060c, metalness: 0.15, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03 });

    const head = new THREE.Mesh(new RoundedBoxGeometry(2.9, 2.3, 2.0, 10, 0.78), shell);
    rig.add(head);
    const visor = new THREE.Mesh(new RoundedBoxGeometry(2.4, 1.62, 0.3, 8, 0.3), glass);
    visor.position.set(0, 0.02, 0.9);
    rig.add(visor);

    // eyes
    const glowTex = glowTexture();
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x38e8ff, toneMapped: false });
    const haloMat = new THREE.SpriteMaterial({ map: glowTex, color: 0x38e8ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55 });
    const eyes: THREE.Mesh[] = [], halos: THREE.Sprite[] = [];
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.56, 0.06, 4, 0.22), eyeMat);
      eye.position.set(sx * 0.58, 0.28, 1.07);
      rig.add(eye); eyes.push(eye);
      const halo = new THREE.Sprite(haloMat);
      halo.position.set(sx * 0.58, 0.28, 1.1); halo.scale.set(1.5, 1.5, 1);
      rig.add(halo); halos.push(halo);
    }

    // LED mouth
    const mouthMat = new THREE.MeshBasicMaterial({ color: 0x38e8ff, toneMapped: false });
    const bars: THREE.Mesh[] = [];
    for (let i = 0; i < MOUTH_BARS; i++) {
      const bar = new THREE.Mesh(new RoundedBoxGeometry(0.1, 1, 0.05, 3, 0.04), mouthMat);
      bar.position.set((i - (MOUTH_BARS - 1) / 2) * 0.125, -0.5, 1.07);
      rig.add(bar); bars.push(bar);
    }

    // ears
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x38e8ff, toneMapped: false });
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.42, 40), dark);
      ear.rotation.z = Math.PI / 2; ear.position.set(sx * 1.62, 0, 0);
      rig.add(ear);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.035, 12, 48), ringMat);
      ring.rotation.y = Math.PI / 2; ring.position.set(sx * 1.84, 0, 0);
      rig.add(ring);
    }

    // antenna
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 16), dark);
    stalk.position.set(0, 1.4, 0); rig.add(stalk);
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0x38e8ff, toneMapped: false });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 24, 16), bulbMat);
    bulb.position.set(0, 1.72, 0); rig.add(bulb);

    // neck and shoulders
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.72, 0.55, 32), dark);
    neck.position.set(0, -1.4, 0); scene.add(neck);
    const shoulders = new THREE.Mesh(new THREE.SphereGeometry(1.7, 48, 24), shell);
    shoulders.scale.set(1.15, 0.38, 0.72); shoulders.position.set(0, -2.1, -0.1); scene.add(shoulders);

    // floor glow
    const floorMat = new THREE.SpriteMaterial({ map: glowTex, color: 0x38e8ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.25 });
    const floor = new THREE.Sprite(floorMat);
    floor.position.set(0, -2.7, -0.4); floor.scale.set(7, 2, 1); scene.add(floor);

    // glow
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(128, 128), 0.7, 0.5, 0.8);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

    const resize = () => {
      const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      camera.aspect = w / h;
      camera.position.z = w / h < 0.9 ? 8.4 / Math.max(0.55, w / h) * 0.85 : 8.4;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    // pointer: the head and eyes follow the cursor
    const pointer = { x: 0, y: 0 };
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      pointer.x = Math.max(-1.3, Math.min(1.3, ((e.clientX - r.left) / r.width) * 2 - 1));
      pointer.y = Math.max(-1.3, Math.min(1.3, ((e.clientY - r.top) / r.height) * 2 - 1));
    };
    window.addEventListener("pointermove", onMove);

    let face: Face = DEFAULT_FACE;
    let raf = 0, last = performance.now() / 1000, t = 0, yaw = 0, pitch = 0, frames = 0;
    const tint = new THREE.Color();
    let lastDraw = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now() / 1000;
      // Draw 24 times a second when calm, 40 when Rizzy is talking or listening. Skip entirely when hidden.
      if (document.hidden || !document.hasFocus() && moodRef.current === "idle" && frames > 3) { last = now; return; }
      const calm = moodRef.current === "idle";
      if (now - lastDraw < (calm ? 1 / 24 : 1 / 40)) return;
      lastDraw = now;
      const dt = Math.min(0.05, now - last); last = now; t += dt;
      face = stepFace(face, targetFor(moodRef.current, t, levelRef.current?.()), dt);

      tint.setHex(face.color);
      eyeMat.color.copy(tint).multiplyScalar(1.1 * face.glow);
      mouthMat.color.copy(tint).multiplyScalar(1.05 * face.glow);
      ringMat.color.copy(tint).multiplyScalar(1.1 * face.glow);
      bulbMat.color.copy(tint).multiplyScalar(face.glow * (1.1 + 0.5 * Math.sin(t * 3)));
      haloMat.color.copy(tint); haloMat.opacity = 0.22 * face.glow;
      floorMat.color.copy(tint);
      faceLight.color.copy(tint); faceLight.intensity = 1.8 * face.glow;

      yaw += (pointer.x * 0.5 - yaw) * Math.min(1, dt * 4);
      pitch += (pointer.y * 0.3 - pitch) * Math.min(1, dt * 4);
      rig.rotation.set(pitch + 0.02 * Math.sin(t * 0.9), yaw, face.tilt);
      rig.position.y = Math.sin(t * 1.3) * 0.07;

      eyes.forEach((eye, i) => {
        eye.scale.set(face.eyeW, face.eyeH * face.eyeOpen, 1);
        eye.position.x = (i === 0 ? -0.58 : 0.58) + face.lookX * 0.13 + pointer.x * 0.05;
        eye.position.y = 0.28 + face.lookY * -0.1 - pointer.y * 0.04;
        halos[i].position.x = eye.position.x; halos[i].position.y = eye.position.y;
        halos[i].scale.setScalar(1.5 * face.eyeW * (0.4 + 0.6 * face.eyeOpen));
      });
      bars.forEach((bar, i) => {
        const centre = 1 - Math.abs(i - (MOUTH_BARS - 1) / 2) / (MOUTH_BARS / 2) * 0.55;
        const wave = 0.25 + 0.75 * Math.abs(Math.sin(t * 9 + i * 0.9));
        bar.scale.y = 0.05 + face.mouth * wave * centre * 0.62;
      });
      ringMat.opacity = 1;
      composer.render();
      if (++frames === 3) (window as unknown as { __rizzyReady?: boolean }).__rizzyReady = true;
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      ro.disconnect();
      composer.dispose(); renderer.dispose(); pmrem.dispose(); glowTex.dispose();
      scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); });
      el.removeChild(renderer.domElement);
    };
  }, []);

  return <div ref={host} className={className} aria-label={`Rizzy robot face, ${mood}`} role="img" />;
}
