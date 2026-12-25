import * as THREE from 'three';

function puffTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    for (let i = 0; i < 34; i++) {
        const angle = i * 2.4;
        const reach = Math.sqrt(i / 34) * 34;
        const x = 64 + Math.cos(angle) * reach;
        const y = 64 + Math.sin(angle) * reach;
        const radius = 28 - reach * 0.2;
        const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
        gradient.addColorStop(0, 'rgba(255,255,255,0.3)');
        gradient.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 128, 128);
    }
    return new THREE.CanvasTexture(canvas);
}

class ParticleSystem {
    constructor(max, map, additive) {
        this.max = max;
        this.items = [];
        this.geometry = new THREE.BufferGeometry();
        const attribute = (name, size) => {
            const buffer = new THREE.BufferAttribute(new Float32Array(max * size), size).setUsage(THREE.DynamicDrawUsage);
            this.geometry.setAttribute(name, buffer);
            return buffer;
        };
        this.position = attribute('position', 3);
        this.tint = attribute('tint', 4);
        this.shape = attribute('shape', 2);
        this.uniforms = { map: { value: map }, viewHeight: { value: 1 } };
        this.points = new THREE.Points(this.geometry, new THREE.ShaderMaterial({
            uniforms: this.uniforms,
            transparent: true,
            depthWrite: false,
            blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
            vertexShader: `
                attribute vec4 tint; attribute vec2 shape; uniform float viewHeight;
                varying vec4 vTint; varying float vTurn;
                void main(){
                    vTint = tint; vTurn = shape.y;
                    vec4 mv = modelViewMatrix * vec4(position, 1.0);
                    gl_PointSize = shape.x * viewHeight * projectionMatrix[1][1] / max(-mv.z, 0.1);
                    gl_Position = projectionMatrix * mv;
                }`,
            fragmentShader: `
                uniform sampler2D map; varying vec4 vTint; varying float vTurn;
                void main(){
                    vec2 p = gl_PointCoord - 0.5;
                    float light = ${additive ? '1.0' : '1.12 - gl_PointCoord.y * 0.55'};
                    float c = cos(vTurn), s = sin(vTurn);
                    float a = texture2D(map, vec2(c * p.x - s * p.y, s * p.x + c * p.y) + 0.5).a;
                    a *= smoothstep(0.5, 0.3, length(p)) * vTint.a;
                    if (a < 0.01) discard;
                    gl_FragColor = vec4(vTint.rgb * light, a);
                    #include <tonemapping_fragment>
                    #include <colorspace_fragment>
                }`,
        }));
        this.points.frustumCulled = false;
    }

    emit(particle) {
        if (this.items.length >= this.max) this.items.shift();
        this.items.push({ vx: 0, vy: 0, vz: 0, gravity: 0, drag: 0.8, alpha: 1, age: 0, turn: Math.random() * 6.3, spin: (Math.random() - 0.5) * 0.8, ...particle });
    }

    update(dt) {
        this.items = this.items.filter((p) => (p.age += dt) < p.life);
        this.items.forEach((p, i) => {
            const k = p.age / p.life;
            const slow = Math.exp(-p.drag * dt);
            p.vx *= slow;
            p.vz *= slow;
            p.vy = p.vy * slow - p.gravity * dt;
            p.x += p.vx * dt;
            p.y = Math.max(0.1, p.y + p.vy * dt);
            p.z += p.vz * dt;
            p.turn += p.spin * dt;
            this.position.setXYZ(i, p.x, p.y, p.z);
            const [r, g, b] = p.from.map((v, c) => v + (p.to[c] - v) * k);
            this.tint.setXYZW(i, r, g, b, p.alpha * Math.min(1, k * 12) * (1 - k) ** 1.2);
            this.shape.setXY(i, p.size + (p.grow - p.size) * Math.sqrt(k), p.turn);
        });
        this.geometry.setDrawRange(0, this.items.length);
        for (const buffer of [this.position, this.tint, this.shape]) buffer.needsUpdate = true;
    }
}

const spread = (amount) => (Math.random() - 0.5) * 2 * amount;
const DUST = [0.62, 0.48, 0.3];
const DUST_END = [0.72, 0.6, 0.42];

export class Effects {
    constructor(scene) {
        this.map = puffTexture();
        this.smoke = new ParticleSystem(700, this.map, false);
        this.fire = new ParticleSystem(400, this.map, true);
        this.light = new THREE.PointLight('#ffb45c', 0, 160, 1.6);
        scene.add(this.smoke.points, this.fire.points, this.light);
    }

    setViewHeight(pixels) {
        this.smoke.uniforms.viewHeight.value = pixels / 2;
        this.fire.uniforms.viewHeight.value = pixels / 2;
    }

    flash(x, y, z, power) {
        this.light.position.set(x, y, z);
        this.light.intensity = power;
    }

    dust(x, z, s) {
        this.smoke.emit({ x: x + spread(1.5 * s), y: 0.5, z: z + spread(0.6 * s), vx: spread(1.5), vy: 0.8 + Math.random(), vz: spread(1.2), life: 1.4 + Math.random(), size: 1.2 * s, grow: 4.2 * s, from: DUST, to: DUST_END, alpha: 0.4 });
    }

    trail(x, y, z, s) {
        this.smoke.emit({ x, y, z, vx: spread(0.4), vy: spread(0.4), vz: spread(0.4), life: 0.9, size: 0.8 * s, grow: 2.2 * s, from: [0.95, 0.9, 0.82], to: [0.75, 0.74, 0.72], alpha: 0.6 });
    }

    burn(x, y, z, s, flames) {
        this.smoke.emit({ x: x + spread(0.5 * s), y, z: z + spread(0.4 * s), vx: 1.5 + spread(0.8), vy: 4.5 + Math.random() * 2.5, vz: spread(0.8), life: 2.6, size: 1.1 * s, grow: 5.5 * s, from: [0.1, 0.09, 0.08], to: [0.3, 0.28, 0.27], alpha: 0.6, drag: 0.35 });
        if (flames) {
            this.fire.emit({ x: x + spread(0.8 * s), y, z: z + spread(0.6 * s), vx: 0.6, vy: 3 + Math.random() * 3, vz: spread(0.6), life: 0.6, size: 1.9 * s, grow: 0.5 * s, from: [1.6, 0.75, 0.2], to: [0.9, 0.15, 0.02], alpha: 0.8 });
        }
    }

    // `dir` is the direction of the shot along (x, y).
    muzzle(x, y, z, dir, s) {
        this.flash(x, y, z, 900);
        for (let i = 0; i < 12; i++) {
            const speed = 4 + Math.random() * 16;
            this.fire.emit({ x, y, z, vx: dir[0] * speed * s + spread(2), vy: dir[1] * speed * s + spread(2), vz: spread(2), life: 0.22 + Math.random() * 0.15, size: 1.5 * s, grow: 2.8 * s, from: [2.2, 1.4, 0.6], to: [1, 0.3, 0.05], drag: 5 });
            this.smoke.emit({ x, y, z, vx: dir[0] * speed + spread(3), vy: dir[1] * speed + spread(2), vz: spread(3), life: 1.3 + Math.random(), size: 1.2 * s, grow: 5 * s, from: [0.85, 0.8, 0.72], to: [0.62, 0.6, 0.57], alpha: 0.5, drag: 2.4 });
        }
    }

    explosion(x, s, direct) {
        this.flash(x, 5, 3, 1500);
        const heat = direct ? 1 : 0.65;
        for (let i = 0; i < 34; i++) {
            const angle = Math.random() * 6.3;
            const speed = (3 + Math.random() * 11) * s;
            this.fire.emit({ x, y: 1.5 * s, z: 0, vx: Math.cos(angle) * speed, vy: Math.random() * 13 * s, vz: Math.sin(angle) * speed, life: (0.5 + Math.random() * 0.7) * (0.6 + heat * 0.5), size: 2.6 * s * heat, grow: 5.5 * s * heat, from: [1.1, 0.44, 0.1], to: [0.75, 0.1, 0.01], alpha: 0.36, drag: 3.4 });
        }
        for (let i = 0; i < 30; i++) {
            const angle = Math.random() * 6.3;
            const speed = (2 + Math.random() * 6) * s;
            const tone = direct ? 0.13 + Math.random() * 0.1 : 0.32 + Math.random() * 0.12;
            this.smoke.emit({ x, y: s, z: 0, vx: Math.cos(angle) * speed, vy: (3 + Math.random() * 10) * s, vz: Math.sin(angle) * speed, life: 1.8 + Math.random() * 1.8, size: 2.2 * s, grow: 9 * s, from: [tone * 1.2, tone, tone * 0.8], to: [0.5, 0.45, 0.4], alpha: 0.8, drag: 1.8 });
        }
        for (let i = 0; i < 46; i++) {
            const angle = Math.random() * 6.3;
            const speed = (5 + Math.random() * 15) * s;
            const spark = i % 2 === 0;
            (spark ? this.fire : this.smoke).emit({ x, y: 0.5, z: 0, vx: Math.cos(angle) * speed, vy: (9 + Math.random() * 17) * s, vz: Math.sin(angle) * speed, life: 0.8 + Math.random() * 0.8, size: (spark ? 0.45 : 0.8) * s, grow: (spark ? 0.2 : 0.6) * s, from: spark ? [2.4, 1.5, 0.6] : [0.2, 0.14, 0.09], to: spark ? [1, 0.3, 0] : [0.25, 0.18, 0.12], gravity: 26 * s, drag: 0.4 });
        }
        for (let i = 0; i < 20; i++) {
            const angle = (i / 20) * 6.3;
            this.smoke.emit({ x, y: 0.5, z: 0, vx: Math.cos(angle) * 20 * s, vy: 0.6, vz: Math.sin(angle) * 20 * s, life: 1.3, size: 1.6 * s, grow: 5 * s, from: DUST, to: DUST_END, alpha: 0.5, drag: 3 });
        }
    }

    update(dt) {
        this.light.intensity *= Math.exp(-7 * dt);
        this.smoke.update(dt);
        this.fire.update(dt);
    }
}
