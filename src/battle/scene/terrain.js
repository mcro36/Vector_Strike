import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FIELD } from '../engine';

const RIVER_X = FIELD.bridge + 9;

// Fixed seed: the valley is always the same place.
export const createRandom = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const smooth = (a, b, v) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

const hash = (x, y) => {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return s - Math.floor(s);
};

const noise = (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const u = smooth(0, 1, x - xi);
    const v = smooth(0, 1, y - yi);
    const top = hash(xi, yi) * (1 - u) + hash(xi + 1, yi) * u;
    const bottom = hash(xi, yi + 1) * (1 - u) + hash(xi + 1, yi + 1) * u;
    return top * (1 - v) + bottom * v;
};

const fbm = (x, y) => noise(x, y) * 0.55 + noise(x * 2.1, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3) * 0.15;

const riverDistance = (x, z) => Math.abs(x - RIVER_X - 26 * Math.sin(z * 0.013) * smooth(18, 90, Math.abs(z)));

// The road runs along z = 0, always flat, because the rules are one-dimensional.
export function terrainHeight(x, z) {
    const side = Math.abs(z);
    const river = riverDistance(x, z);
    let h = smooth(13, 85, side) * (fbm(x * 0.014 + 7, z * 0.014) * (z < 0 ? 44 : 15) - 3);
    h += smooth(95, 300, -z) * (35 + 105 * fbm(x * 0.009 + 3, z * 0.009));
    h += smooth(90, 280, -x) * (30 + 90 * fbm(x * 0.01, z * 0.01 + 9));
    h *= 0.15 + 0.85 * smooth(14, 80, river);
    return h + (-8 - h) * (1 - smooth(6.5, 13, river));
}

function buildGround() {
    const geometry = new THREE.PlaneGeometry(1060, 900, 212, 180);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(190, 0, 20);
    const position = geometry.attributes.position;
    const colors = new Float32Array(position.count * 3);
    const grass = new THREE.Color('#6d8f3a');
    const meadow = new THREE.Color('#a3a549');
    const forest = new THREE.Color('#47692f');
    const rock = new THREE.Color('#8d8073');
    const sand = new THREE.Color('#c4a876');
    const color = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
        const x = position.getX(i);
        const z = position.getZ(i);
        const h = terrainHeight(x, z);
        position.setY(i, h);
        color.copy(grass).lerp(meadow, smooth(0.35, 0.7, fbm(x * 0.03, z * 0.03)));
        color.lerp(forest, smooth(8, 30, h) * 0.8);
        color.lerp(rock, smooth(42, 75, h));
        color.lerp(sand, 1 - smooth(9, 17, riverDistance(x, z)));
        color.offsetHSL(0, 0, (hash(x, z) - 0.5) * 0.035);
        color.toArray(colors, i * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const ground = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }));
    ground.receiveShadow = true;
    return ground;
}

function buildRoad(random) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#a58a62';
    ctx.fillRect(0, 0, 512, 128);
    for (let i = 0; i < 2600; i++) {
        ctx.fillStyle = random() > 0.5 ? 'rgba(92,72,46,0.22)' : 'rgba(222,196,150,0.22)';
        const size = 1 + random() * 4;
        ctx.fillRect(random() * 512, random() * 128, size * 2, size);
    }
    for (const y of [42, 86]) {
        for (let x = 0; x < 512; x += 6) {
            ctx.fillStyle = `rgba(70,52,32,${0.3 + random() * 0.25})`;
            ctx.fillRect(x, y - 7 + random() * 3, 4, 13);
        }
    }
    // Ragged, fading edges blend the road into the grass.
    ctx.globalCompositeOperation = 'destination-out';
    for (let x = 0; x < 512; x += 3) {
        for (const top of [true, false]) {
            const depth = 5 + random() * 11;
            ctx.fillRect(x, top ? 0 : 128 - depth, 3, depth);
        }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.repeat.x = 18;
    texture.anisotropy = 8;
    const material = new THREE.MeshStandardMaterial({ map: texture, transparent: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 });
    const group = new THREE.Group();
    for (const [from, to] of [[-190, 317], [341, 700]]) {
        const road = new THREE.Mesh(new THREE.PlaneGeometry(to - from, 14), material);
        road.rotation.x = -Math.PI / 2;
        road.position.set((from + to) / 2, 0.12, 0);
        road.receiveShadow = true;
        group.add(road);
    }
    return group;
}

function paint(geometry, hex) {
    const color = new THREE.Color(hex);
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const colors = new Float32Array(flat.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    flat.deleteAttribute('uv');
    return flat;
}

function scatter(geometry, spots, { shadow = true } = {}) {
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }), spots.length);
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    spots.forEach((spot, i) => {
        dummy.position.set(spot.x, spot.y ?? terrainHeight(spot.x, spot.z) - 0.3, spot.z);
        dummy.rotation.y = spot.turn;
        dummy.scale.set(spot.size, spot.size * (spot.tall ?? 1), spot.size);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, tint.setScalar(0.78 + spot.shade * 0.4));
    });
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    return mesh;
}

// Keeps the strip between the camera and the road clear.
const blocksView = (x, z) => z > -15 && z < 215 && x > -70 && x < 520;

function buildVegetation(random) {
    const pines = [];
    const oaks = [];
    const bushes = [];
    const rocks = [];
    for (let i = 0; i < 6000 && pines.length < 1100; i++) {
        const x = -250 + random() * 880;
        const z = -330 + random() * 500;
        const h = terrainHeight(x, z);
        if (blocksView(x, z) || h < -1 || h > 62 || riverDistance(x, z) < 17) continue;
        const density = fbm(x * 0.02 + 40, z * 0.02);
        const spot = { x, z, turn: random() * 7, size: 0.8 + random() * 0.9, tall: 0.9 + random() * 0.4, shade: random() };
        if (density > 0.5) pines.push(spot);
        else if (density > 0.43 && z > -110) oaks.push(spot);
    }
    for (let i = 0; i < 1500; i++) {
        const x = -70 + random() * 560;
        const z = (random() > 0.45 ? 1 : -1) * (9 + random() ** 2 * 75);
        if (riverDistance(x, z) < 14) continue;
        const spot = { x, z, turn: random() * 7, size: 0.5 + random() * 0.9, shade: random() };
        if (i % 14 === 0) rocks.push(spot);
        else bushes.push(spot);
    }

    const pine = mergeGeometries([
        paint(new THREE.CylinderGeometry(0.35, 0.5, 3, 5).translate(0, 1.5, 0), '#5d4630'),
        paint(new THREE.ConeGeometry(3, 5, 7).translate(0, 4.6, 0), '#35592f'),
        paint(new THREE.ConeGeometry(2.4, 4.4, 7).rotateY(0.6).translate(0, 7.4, 0), '#3f6834'),
        paint(new THREE.ConeGeometry(1.6, 3.8, 7).rotateY(1.2).translate(0, 10, 0), '#4c783a'),
    ]);
    const oak = mergeGeometries([
        paint(new THREE.CylinderGeometry(0.4, 0.6, 4, 5).translate(0, 2, 0), '#6b5138'),
        paint(new THREE.IcosahedronGeometry(3, 0).translate(0, 6, 0), '#8c8f35'),
        paint(new THREE.IcosahedronGeometry(2.2, 0).translate(1.7, 7.3, 0.6), '#a39a3a'),
        paint(new THREE.IcosahedronGeometry(2, 0).translate(-1.6, 7, -0.8), '#c08a34'),
    ]);
    const bush = mergeGeometries([0, 1.3, 2.6, 3.9, 5.2].map((turn) =>
        paint(new THREE.ConeGeometry(0.16, 1.7, 3).translate(0, 0.8, 0).rotateZ(0.42).rotateY(turn), '#9aa24a')));
    const rock = paint(new THREE.DodecahedronGeometry(1.1, 0).scale(1.3, 0.7, 1), '#958a7e');

    const group = new THREE.Group();
    group.add(scatter(pine, pines), scatter(oak, oaks), scatter(bush, bushes, { shadow: false }), scatter(rock, rocks));
    return group;
}

function buildVillage(random) {
    const group = new THREE.Group();
    const roofShape = new THREE.Shape([new THREE.Vector2(-4.2, 0), new THREE.Vector2(0, 3.6), new THREE.Vector2(4.2, 0)]);
    const wall = new THREE.MeshStandardMaterial({ color: '#e5d6b8', flatShading: true, roughness: 1 });
    const roof = new THREE.MeshStandardMaterial({ color: '#a8512f', flatShading: true, roughness: 1 });
    const dark = new THREE.MeshStandardMaterial({ color: '#3b352e', roughness: 1 });
    for (const [x, z, turn] of [[352, -27, 0.1], [373, -36, -0.5], [398, -26, 0.25], [420, -44, 1.2], [384, -58, 0.7], [292, -34, -0.3], [270, -50, 0.8], [434, -25, 0]]) {
        const house = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(11, 5.5, 7.4).translate(0, 2.4, 0), wall);
        const top = new THREE.Mesh(new THREE.ExtrudeGeometry(roofShape, { depth: 12, bevelEnabled: false }).translate(0, 5, -6).rotateY(Math.PI / 2), roof);
        const chimney = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1).translate(3, 7.4, 1.4), wall);
        house.add(body, top, chimney);
        for (const wx of [-3.4, 0, 3.4]) {
            const door = wx === 0;
            house.add(new THREE.Mesh(new THREE.BoxGeometry(1.5, door ? 3 : 1.6, 0.2).translate(wx, door ? 1.5 : 2.9, 3.75), dark));
        }
        house.position.set(x, terrainHeight(x, z) - 0.3, z);
        house.rotation.y = turn;
        house.scale.setScalar(1 + random() * 0.25);
        house.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
        group.add(house);
    }
    return group;
}

function buildBridge() {
    const group = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: '#7d3f31', flatShading: true, roughness: 0.7, metalness: 0.25 });
    const stone = new THREE.MeshStandardMaterial({ color: '#a59a8a', flatShading: true, roughness: 1 });
    const planks = new THREE.MeshStandardMaterial({ color: '#8b6f4e', flatShading: true, roughness: 1 });
    const beam = (x1, y1, x2, y2, z) => {
        const length = Math.hypot(x2 - x1, y2 - y1);
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(length, 0.55, 0.55), steel);
        mesh.position.set((x1 + x2) / 2, (y1 + y2) / 2, z);
        mesh.rotation.z = Math.atan2(y2 - y1, x2 - x1);
        group.add(mesh);
    };
    for (let i = 0; i < 20; i++) {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.5, 12.4), planks);
        plank.position.set(-13.3 + i * 1.4, 0.05, 0);
        group.add(plank);
    }
    for (const z of [-6.4, 6.4]) {
        beam(-14, 0, 14, 0, z);
        beam(-9.3, 6, 9.3, 6, z);
        for (let i = 0; i < 3; i++) {
            const x = -14 + i * 9.33;
            beam(x, 0, x + 4.67, 6, z);
            beam(x + 4.67, 6, x + 9.33, 0, z);
        }
    }
    for (const x of [-12.5, 12.5]) group.add(new THREE.Mesh(new THREE.BoxGeometry(4, 9, 14).translate(x, -4.6, 0), stone));
    group.position.x = RIVER_X;
    group.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
    return group;
}

function buildPosts() {
    const post = mergeGeometries([
        paint(new THREE.BoxGeometry(0.6, 3.4, 0.6).translate(0, 1.7, 0), '#f2ead8'),
        paint(new THREE.BoxGeometry(0.64, 0.8, 0.64).translate(0, 2.9, 0), '#c8402c'),
    ]);
    const spots = [];
    for (let x = 0; x <= FIELD.length; x += 40) {
        if (x !== FIELD.bridge) spots.push({ x, y: 0, z: 9, turn: 0, size: 1, shade: 0.55 });
    }
    return scatter(post, spots);
}

function buildWater() {
    const geometry = new THREE.PlaneGeometry(150, 900, 24, 120);
    geometry.rotateX(-Math.PI / 2);
    const water = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: '#3b93a6', flatShading: true, roughness: 0.25, metalness: 0.15 }));
    water.position.set(RIVER_X, -4.4, 20);
    water.receiveShadow = true;
    const position = geometry.attributes.position;
    const base = position.array.slice();
    water.userData.update = (time) => {
        for (let i = 0; i < position.count; i++) {
            const x = base[i * 3];
            const z = base[i * 3 + 2];
            position.setY(i, Math.sin(x * 0.5 + time * 1.3) * 0.22 + Math.sin(z * 0.34 + time * 1.9 + x) * 0.25);
        }
        position.needsUpdate = true;
    };
    return water;
}

function buildClouds(random) {
    const group = new THREE.Group();
    const material = new THREE.MeshBasicMaterial({ color: '#fff3df', transparent: true, opacity: 0.85, fog: false });
    for (let i = 0; i < 13; i++) {
        const cloud = new THREE.Group();
        for (let j = 0; j < 5; j++) {
            const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(11 + random() * 13, 1), material);
            puff.position.set((j - 2) * 17, random() * 7, random() * 14);
            puff.scale.y = 0.42;
            cloud.add(puff);
        }
        cloud.position.set(-520 + random() * 900, 175 + random() * 90, -560 + random() * 180);
        group.add(cloud);
    }
    return group;
}

function buildSky(sunDirection) {
    return new THREE.Mesh(
        new THREE.SphereGeometry(1500, 32, 20),
        new THREE.ShaderMaterial({
            side: THREE.BackSide,
            depthWrite: false,
            fog: false,
            uniforms: { sun: { value: sunDirection.clone().normalize() } },
            vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: `
                varying vec3 vDir; uniform vec3 sun;
                void main(){
                    vec3 d = normalize(vDir);
                    float h = clamp(d.y, 0.0, 1.0);
                    vec3 c = mix(vec3(1.0, 0.77, 0.50), vec3(0.42, 0.66, 0.80), smoothstep(0.0, 0.22, h));
                    c = mix(c, vec3(0.10, 0.30, 0.52), smoothstep(0.18, 0.75, h));
                    float s = max(dot(d, sun), 0.0);
                    c += vec3(1.0, 0.72, 0.38) * (pow(s, 7.0) * 0.35 + pow(s, 400.0) * 3.0);
                    gl_FragColor = vec4(c, 1.0);
                    #include <colorspace_fragment>
                }`,
        }),
    );
}

export function buildWorld(sunDirection) {
    const random = createRandom(11);
    const world = new THREE.Group();
    const water = buildWater();
    const sky = buildSky(sunDirection);
    world.add(
        sky, buildClouds(random), buildGround(), buildRoad(random), water,
        buildVegetation(random), buildVillage(random), buildBridge(), buildPosts(),
    );
    return { world, sky, updateWater: water.userData.update };
}
