import * as THREE from 'three';
import { FIELD } from '../engine';
import { buildWorld, terrainHeight } from './terrain';
import { buildMortarTruck, buildShell, buildShelter, buildTank } from './models';
import { Effects } from './particles';

const GRAVITY = 9.8;
const SUN = new THREE.Vector3(-110, 105, 120);

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// Draws the battlefield. It holds no rules: it receives a state and turns the
// differences between one state and the next into movement and effects.
export class BattleScene {
    constructor(container, { reducedMotion = false } = {}) {
        this.container = container;
        this.reducedMotion = reducedMotion;
        this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.08;
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFShadowMap;
        this.renderer.domElement.style.cssText = 'display:block;width:100%;height:100%';
        container.appendChild(this.renderer.domElement);

        this.scene = new THREE.Scene();
        this.scene.fog = new THREE.Fog('#e3c39a', 260, 980);
        this.camera = new THREE.PerspectiveCamera(35, 1, 1, 2400);
        this.look = new THREE.Vector3(200, 0, 0);
        this.goal = { position: new THREE.Vector3(), look: new THREE.Vector3() };
        this.inset = 0;
        this.shake = 0;
        this.lastFrame = performance.now();
        this.slowness = 0;
        this.time = 0;

        const sun = new THREE.DirectionalLight('#ffd9a3', 3.4);
        sun.position.copy(SUN).add(new THREE.Vector3(200, 0, 0));
        sun.target.position.set(200, 0, 0);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        Object.assign(sun.shadow.camera, { left: -270, right: 270, top: 130, bottom: -110, near: 1, far: 460 });
        sun.shadow.bias = -0.0006;
        sun.shadow.normalBias = 0.6;
        this.scene.add(sun, sun.target, new THREE.HemisphereLight('#bfdcf2', '#8a7448', 1.5));

        const { world, sky, updateWater } = buildWorld(SUN);
        this.sky = sky;
        this.updateWater = updateWater;
        this.scene.add(world);

        this.tank = buildTank();
        this.truck = buildMortarTruck();
        this.shelter = buildShelter();
        this.shell = buildShell();
        this.enemyShell = buildShell();
        this.craters = new THREE.Group();
        this.scene.add(this.tank.root, this.truck.root, this.shelter, this.shell, this.enemyShell, this.craters);
        this.buildAimMarker();
        this.buildThreatLine();
        this.effects = new Effects(this.scene);
        this.recoil = { tank: 0, truck: 0 };
        this.state = null;
        this.tankScale = 1.6;
        this.truckScale = 1.7;

        this.observer = new ResizeObserver(() => this.resize());
        this.observer.observe(container);
        this.resize();
    }

    buildAimMarker() {
        const material = new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false, fog: false, toneMapped: false });
        this.aim = new THREE.Group();
        this.aimRing = new THREE.Group();
        for (let i = 0; i < 4; i++) {
            this.aimRing.add(new THREE.Mesh(new THREE.RingGeometry(6.4, 7.6, 14, 1, i * Math.PI / 2 + 0.25, 1.07).rotateX(-Math.PI / 2), material));
        }
        const dot = new THREE.Mesh(new THREE.CircleGeometry(1.4, 20).rotateX(-Math.PI / 2), material);
        this.beam = new THREE.Mesh(
            new THREE.CylinderGeometry(0.7, 0.7, 34, 10, 1, true).translate(0, 17, 0),
            new THREE.ShaderMaterial({
                transparent: true, depthWrite: false, side: THREE.DoubleSide,
                vertexShader: 'varying float h; void main(){ h = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
                fragmentShader: 'varying float h; void main(){ gl_FragColor = vec4(1.0, 0.82, 0.25, (1.0 - h) * 0.7); }',
            }),
        );
        this.aim.add(this.aimRing, dot, this.beam);
        this.aim.position.y = 0.4;
        this.scene.add(this.aim);
    }

    buildThreatLine() {
        const material = new THREE.MeshBasicMaterial({ color: '#ff4a2e', transparent: true, opacity: 0.8, fog: false, toneMapped: false });
        this.threatDots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.6, 8, 6), material, 26);
        this.threatDots.frustumCulled = false;
        this.scene.add(this.threatDots);
    }

    resize() {
        const { clientWidth: width, clientHeight: height } = this.container;
        if (!width || !height) return;
        this.width = width;
        this.height = height;
        this.renderer.setSize(width, height, false);
        this.camera.aspect = width / height;
        this.applyInset();
    }

    // Pixels at the bottom covered by the controls: the action is centred above them.
    setInset(pixels) {
        this.insetGoal = pixels;
        if (this.inset === 0 && !this.state) this.inset = pixels;
    }

    applyInset() {
        this.camera.setViewOffset(this.width, this.height, 0, this.inset / 2, this.width, this.height);
        this.camera.updateProjectionMatrix();
        this.effects?.setViewHeight(this.renderer.domElement.height);
    }

    setState(next) {
        const prev = this.state;
        this.state = next;
        const fresh = !prev || prev.battleId !== next.battleId;
        if (fresh) {
            this.craters.clear();
            this.tank.setBurnt(false);
            this.shot = null;
        }
        if (fresh || prev.destroyed !== next.destroyed) this.tank.setBurnt(next.destroyed);

        if (!fresh) {
            const { tank, truck } = this;
            if (next.shell && !prev.shell) {
                this.recoil.truck = 1;
                this.effects.muzzle(next.mortarX + truck.muzzle.x * this.truckScale, truck.muzzle.y * this.truckScale, 0, [-0.5, 0.86], this.truckScale);
                this.kick(0.5);
            }
            if (next.enemyShell && !prev.enemyShell) {
                const s = this.tankScale;
                this.recoil.tank = 1;
                this.effects.muzzle(next.tankX + tank.muzzle.x * s, tank.muzzle.y * s, 0, [1, 0.1], s);
                this.kick(0.5);
            }
            for (const blast of next.blasts) {
                if (prev.blasts.some((b) => b.id === blast.id)) continue;
                this.effects.explosion(blast.x, 1.9, blast.direct);
                this.addCrater(blast.x);
                this.kick(blast.direct ? 2.2 : 1.4);
            }
            for (const [vehicle, moved] of [[tank, next.tankX - prev.tankX], [truck, next.mortarX - prev.mortarX]]) {
                const scale = vehicle === tank ? this.tankScale : this.truckScale;
                for (const wheel of vehicle.wheels) wheel.rotation.z -= moved / (vehicle.wheelRadius * scale);
            }
            this.moving = { tank: next.tankX !== prev.tankX, truck: next.mortarX !== prev.mortarX };
        }
    }

    kick(amount) {
        if (!this.reducedMotion) this.shake = Math.max(this.shake, amount);
    }

    addCrater(x) {
        const crater = new THREE.Mesh(
            new THREE.CircleGeometry(5.5 + Math.random() * 1.5, 11).rotateX(-Math.PI / 2),
            new THREE.MeshStandardMaterial({ color: '#2e241a', transparent: true, opacity: 0.72, roughness: 1, polygonOffset: true, polygonOffsetFactor: -4 }),
        );
        crater.position.set(x, 0.2 + this.craters.children.length * 0.01, 0);
        crater.receiveShadow = true;
        this.craters.add(crater);
    }

    // Closest three-quarter view that still shows everything needed to plan.
    framePlan() {
        const { tankX, mortarX, threat, aim } = this.state;
        const xs = [tankX - 18, mortarX + 12, FIELD.bridge + 20, aim ?? tankX];
        if (threat) xs.push(threat.shelter + 14);
        const left = Math.min(...xs);
        const right = Math.max(...xs);
        const key = [left, right, this.width, this.height, this.insetGoal].join();
        if (key === this.planKey) return this.plan;
        this.planKey = key;

        const probe = this.camera.clone();
        const inset = this.insetGoal ?? 0;
        probe.setViewOffset(this.width, this.height, 0, inset / 2, this.width, this.height);
        const look = new THREE.Vector3();
        const position = new THREE.Vector3();
        const point = new THREE.Vector3();
        const direction = new THREE.Vector3(0.3, 0.3, 0.9).normalize();
        const floor = -1 + (2 * inset) / this.height + 0.08;
        for (let distance = 70; distance < 1300; distance += 8) {
            // Perspective enlarges the near (right) end, so look slightly towards it.
            for (const bias of [0.5, 0.54, 0.58, 0.62, 0.66]) {
                look.set(left + (right - left) * bias, 6, 0);
                position.copy(look).addScaledVector(direction, distance);
                probe.position.copy(position);
                probe.lookAt(look);
                probe.updateMatrixWorld();
                const fits = [[left, 0], [left, 26], [right, 0], [right, 26]].every(([x, y]) => {
                    point.set(x, y, 0).project(probe);
                    return Math.abs(point.x) < 0.97 && point.y > floor && point.y < 0.8;
                });
                if (fits) return (this.plan = { position: position.clone(), look: look.clone() });
            }
        }
        return (this.plan = { position: position.clone(), look: look.clone() });
    }

    updateCamera(dt) {
        const { shot, tankX, mortarX, aim } = this.state;
        const { position, look } = this.goal;
        if (shot === 'plan') {
            const plan = this.framePlan();
            position.copy(plan.position);
            look.copy(plan.look);
        } else if (shot === 'mortar') {
            position.set(mortarX + 25, 9, 31);
            look.set(mortarX - 5, 9, 0);
        } else if (shot === 'evade') {
            position.set(mortarX + 34, 15, 38);
            look.set(mortarX - 14, 5, 0);
        } else if (shot === 'impact') {
            const gap = Math.min(120, Math.abs(tankX - aim));
            const centre = (tankX + aim) / 2;
            const distance = 50 + gap * 0.85;
            position.set(centre + distance * 0.55, 5 + distance * 0.27, distance * 0.8);
            look.set(centre, 6, 0);
        } else if (shot === 'end') {
            // Leaves the left side of wide screens free for the report.
            const aside = this.width > this.height ? 13 : 0;
            position.set(tankX + 14 - aside, 9, 40);
            look.set(tankX - aside, 5, 0);
        } else {
            position.set(tankX + 32, 10, 33);
            look.set(tankX + 5, 5, 0);
        }
        position.y = Math.max(position.y, terrainHeight(position.x, position.z) + 4);

        // Film cuts between shots; glides back to the planning view.
        const cut = !this.shot || (shot !== this.shot && shot !== 'plan');
        this.shot = shot;
        const ease = cut || (this.reducedMotion && shot === 'plan') ? 1 : 1 - Math.exp(-(shot === 'plan' ? 3.2 : 9) * dt);
        if (cut) this.base = position.clone();
        else this.base.lerp(position, ease);
        this.look.lerp(look, ease);
        this.inset += ((this.insetGoal ?? 0) - this.inset) * (cut ? 1 : 1 - Math.exp(-7 * dt));
        this.applyInset();

        this.shake *= Math.exp(-4.5 * dt);
        const jolt = () => (Math.random() - 0.5) * this.shake;
        this.camera.position.copy(this.base).add(new THREE.Vector3(jolt(), jolt(), jolt()));
        this.camera.lookAt(this.look);
        this.camera.updateMatrixWorld();
        // Haze belongs to the mountains, however far the camera has to stand.
        this.sky.position.copy(this.camera.position);
        this.scene.fog.near = Math.max(260, this.camera.position.distanceTo(this.look) * 1.15);
        this.scene.fog.far = this.scene.fog.near + 720;
    }

    updateVehicles(dt) {
        const { state, tank, truck, effects, time } = this;
        // Seen from afar vehicles are drawn larger, like pieces on a board.
        this.tankScale = clamp(this.camera.position.distanceTo(tank.root.position) / 75, 1.6, 4);
        this.truckScale = clamp(this.camera.position.distanceTo(truck.root.position) / 75, 1.7, 2.7);
        truck.root.scale.setScalar(this.truckScale);
        this.shelter.scale.setScalar(this.truckScale);
        const s = this.tankScale;
        tank.root.scale.setScalar(s);
        tank.root.position.set(state.tankX, 0.1, 0);
        truck.root.position.set(state.mortarX, 0.1, 0);

        this.recoil.tank *= Math.exp(-6 * dt);
        this.recoil.truck *= Math.exp(-6 * dt);
        tank.gun.position.x = 1.5 - this.recoil.tank * 0.8;
        tank.body.rotation.z = this.recoil.tank * 0.06 + (this.moving?.tank ? Math.sin(time * 13) * 0.012 : 0);
        truck.pipe.position.y = -this.recoil.truck * 0.9;
        truck.body.position.y = -this.recoil.truck * 0.16 + (this.moving?.truck ? Math.sin(time * 17) * 0.04 : 0);

        const chance = (rate) => Math.random() < rate * dt;
        if (this.moving?.tank) for (const z of [-1.5, 1.5]) if (chance(26)) effects.dust(state.tankX - 3.2 * s, z * s, s * 0.8);
        if (this.moving?.truck) for (const z of [-1, 1]) if (chance(26)) effects.dust(state.mortarX, z * this.truckScale, this.truckScale);
        if (state.destroyed) {
            if (chance(26)) effects.burn(state.tankX, 2.6 * s, 0, s, true);
        } else if (state.armor < 3 && chance(state.armor < 2 ? 18 : 8)) {
            effects.burn(state.tankX - 2.4 * s, 2 * s, 0, s * 0.6, state.armor < 2);
        }
        if (state.mortarHp < 2 && chance(10)) effects.burn(state.mortarX + 3.4 * this.truckScale, 2 * this.truckScale, 0, this.truckScale * 0.6, state.mortarHp < 1);
    }

    updateProjectiles() {
        const { state, shell, enemyShell, truck, tank } = this;
        shell.visible = Boolean(state.shell);
        if (state.shell) {
            const { from, target, flight, elapsed } = state.shell;
            const k = elapsed / flight;
            const start = new THREE.Vector2(from + truck.muzzle.x * this.truckScale, truck.muzzle.y * this.truckScale);
            const y = start.y * (1 - k) + (GRAVITY * elapsed * (flight - elapsed)) / 2;
            const vx = (target - start.x) / flight;
            const vy = -start.y / flight + (GRAVITY * (flight - 2 * elapsed)) / 2;
            shell.position.set(start.x + vx * elapsed, y, 0);
            shell.rotation.z = Math.atan2(vy, vx);
            shell.scale.setScalar(1.5);
            this.effects.trail(shell.position.x, y, 0, 1.3);
        }
        enemyShell.visible = Boolean(state.enemyShell);
        if (state.enemyShell) {
            const { progress, target } = state.enemyShell;
            const startX = state.tankX + tank.muzzle.x * this.tankScale;
            const startY = tank.muzzle.y * this.tankScale;
            const y = startY * (1 - progress) + Math.sin(progress * Math.PI) * 24;
            enemyShell.position.set(startX + (target - startX) * progress, y, 0);
            enemyShell.rotation.z = Math.atan2(Math.cos(progress * Math.PI) * 75 - startY, target - startX);
            enemyShell.scale.setScalar(1.5);
            this.effects.trail(enemyShell.position.x, y, 0, 1.3);
        }
    }

    updateMarkers() {
        const { state, time } = this;
        this.aim.visible = state.aim !== null;
        if (this.aim.visible) {
            this.aim.position.x = state.aim;
            this.beam.visible = state.shot === 'plan';
            this.aimRing.rotation.y = this.reducedMotion ? 0 : time * 0.7;
        }
        this.shelter.visible = Boolean(state.threat);
        if (state.threat) this.shelter.position.x = state.threat.shelter;

        const aiming = Boolean(state.threat) && state.shot === 'plan';
        this.threatDots.visible = aiming;
        if (aiming) {
            const matrix = new THREE.Matrix4();
            const from = state.tankX + 18;
            const to = state.mortarX - 9;
            const drift = this.reducedMotion ? 0 : (time * 0.8) % 1;
            for (let i = 0; i < this.threatDots.count; i++) {
                const k = (i + drift) / this.threatDots.count;
                matrix.setPosition(from + (to - from) * k, 7 + Math.sin(k * Math.PI) * 24, 0);
                this.threatDots.setMatrixAt(i, matrix);
            }
            this.threatDots.instanceMatrix.needsUpdate = true;
        }
    }

    // Slow devices trade sharpness for a steady frame rate.
    adaptQuality(elapsed) {
        if (elapsed > 0.5) return; // tab was in the background
        this.slowness = clamp(this.slowness + (elapsed > 0.03 ? 1 : -2), 0, 60);
        const ratio = this.renderer.getPixelRatio();
        if (this.slowness < 60 || ratio <= 0.75) return;
        this.slowness = 0;
        this.renderer.setPixelRatio(Math.max(0.75, ratio - 0.5));
        this.resize();
    }

    render() {
        if (!this.state || !this.width) return;
        const now = performance.now();
        const elapsed = (now - this.lastFrame) / 1000;
        this.lastFrame = now;
        this.adaptQuality(elapsed);
        const dt = Math.min(0.06, elapsed);
        this.time += dt;
        this.updateCamera(dt);
        this.updateVehicles(dt);
        this.updateProjectiles();
        this.updateMarkers();
        if (!this.reducedMotion) this.updateWater(this.time);
        this.effects.update(dt);
        this.renderer.render(this.scene, this.camera);
    }

    // World point to CSS pixels, or null when it is behind the camera.
    project(x, y, z = 0) {
        const point = new THREE.Vector3(x, y, z).project(this.camera);
        if (point.z > 1) return null;
        return { x: ((point.x + 1) / 2) * this.width, y: ((1 - point.y) / 2) * this.height };
    }

    // Road position under a click.
    pick(clientX, clientY) {
        const rect = this.container.getBoundingClientRect();
        const pointer = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2);
        const caster = new THREE.Raycaster();
        caster.setFromCamera(pointer, this.camera);
        const hit = caster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
        return hit && Math.abs(hit.z) < 45 ? hit.x : null;
    }

    dispose() {
        this.observer.disconnect();
        this.scene.traverse((object) => {
            object.geometry?.dispose();
            object.material?.map?.dispose();
            object.material?.dispose();
        });
        this.effects.map.dispose();
        this.renderer.dispose();
        this.renderer.domElement.remove();
    }
}
