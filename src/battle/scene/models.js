import * as THREE from 'three';

// Vehicles are built around x = 0, facing +x, in metres.

const steel = (color, extra) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.72, metalness: 0.18, ...extra });

function add(parent, geometry, material, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
}

// Extrudes a side profile (x, y) across the width of the vehicle.
function profile(points, width, bevel = 0.08) {
    const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, steps: 1 });
    return geometry.translate(0, 0, -(width - bevel * 2) / 2);
}

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const tube = (r1, r2, length, sides = 12) => new THREE.CylinderGeometry(r1, r2, length, sides).rotateZ(-Math.PI / 2);
const wheelShape = (radius, width, sides = 12) => new THREE.CylinderGeometry(radius, radius, width, sides).rotateX(Math.PI / 2);

function addWheels(parent, spots, radius, width, tyre, hub) {
    return spots.map(([x, y, z]) => {
        const wheel = new THREE.Group();
        add(wheel, wheelShape(radius, width), tyre);
        add(wheel, wheelShape(radius * 0.52, width + 0.08, 6), hub);
        wheel.position.set(x, y, z);
        parent.add(wheel);
        return wheel;
    });
}

export function buildTank() {
    const root = new THREE.Group();
    const armor = steel('#b8793f');
    const plate = steel('#96592c');
    const dark = steel('#322c27', { metalness: 0.35 });
    const track = steel('#26221f', { roughness: 0.95 });
    const mark = steel('#c9331f');
    const paints = [armor, plate, mark];

    const body = new THREE.Group();
    root.add(body);
    add(body, profile([[-3.5, 1.05], [-3.65, 1.65], [-3.3, 1.95], [1.7, 1.95], [3.7, 1.35], [3.2, 0.75], [-3.1, 0.75]], 2.3), armor);
    for (const side of [-1, 1]) {
        add(body, profile([[-3.7, 0.95], [-3.1, 1.32], [3.2, 1.32], [3.85, 0.95], [3.05, 0.02], [-2.95, 0.02]], 0.68, 0.05), track, 0, 0, side * 1.5);
        add(body, profile([[-3.75, 1.2], [-3.75, 1.62], [3.2, 1.62], [3.95, 1.2], [3.6, 1.05], [-3.5, 1.05]], 0.86, 0.04), plate, 0, 0, side * 1.5);
        for (let i = 0; i < 4; i++) add(body, box(1.25, 0.5, 0.07), armor, -2.45 + i * 1.5, 1.13, side * 1.95);
        add(body, box(1.1, 0.36, 0.6), dark, -2.7, 1.8, side * 1.45);
    }
    for (let i = 0; i < 5; i++) add(body, box(0.14, 0.08, 1.7), dark, -3.1 + i * 0.3, 2, 0);
    add(body, box(0.12, 0.2, 0.3), steel('#ffe3a3', { emissive: '#ffb648', emissiveIntensity: 1.5 }), 3.42, 1.55, 0.85);

    const wheelSpots = [];
    for (const side of [-1, 1]) {
        for (let i = 0; i < 6; i++) wheelSpots.push([-2.6 + i * 1.04, 0.5, side * 1.62]);
    }
    const wheels = addWheels(body, wheelSpots, 0.44, 0.56, dark, plate);

    const turret = new THREE.Group();
    turret.position.set(-0.35, 1.95, 0);
    body.add(turret);
    add(turret, profile([[-2, 0.1], [-2.15, 0.6], [-1.5, 1.02], [0.7, 1.02], [1.75, 0.5], [1.5, 0]], 2.2, 0.16), armor);
    add(turret, box(1, 0.5, 2), plate, -2.2, 0.45, 0);
    add(turret, new THREE.CylinderGeometry(0.42, 0.48, 0.3, 10), plate, -0.6, 1.17, 0.5);
    add(turret, box(0.5, 0.26, 0.4), dark, 0.35, 1.18, -0.5);
    add(turret, new THREE.CylinderGeometry(0.02, 0.03, 2.6, 4), dark, -1.7, 2.2, -0.75);
    for (const side of [-1, 1]) add(turret, box(0.7, 0.34, 0.04), mark, -0.6, 0.55, side * 1.24);
    const gun = new THREE.Group();
    gun.position.set(1.5, 0.5, 0);
    turret.add(gun);
    add(gun, box(0.6, 0.62, 0.8), plate, 0.1, 0, 0);
    add(gun, tube(0.12, 0.16, 4), dark, 2.3, 0, 0);
    add(gun, tube(0.2, 0.2, 0.7), dark, 2.3, 0, 0);
    add(gun, tube(0.21, 0.21, 0.45, 8), dark, 4.35, 0, 0);

    const colors = paints.map((material) => material.color.clone());
    return {
        root, body, turret, gun, wheels, wheelRadius: 0.44, muzzle: new THREE.Vector3(5.9, 2.5, 0),
        setBurnt(burnt) {
            paints.forEach((material, i) => material.color.copy(burnt ? new THREE.Color('#2b2522') : colors[i]));
            turret.rotation.set(burnt ? 0.16 : 0, burnt ? 0.7 : 0, burnt ? -0.12 : 0);
            turret.position.y = burnt ? 2.15 : 1.95;
            gun.rotation.z = burnt ? -0.16 : 0;
        },
    };
}

export function buildMortarTruck() {
    const root = new THREE.Group();
    const paint = steel('#4f6b4a');
    const light = steel('#6a8760');
    const dark = steel('#262a28', { metalness: 0.3 });
    const glass = steel('#9fd3e0', { roughness: 0.15, metalness: 0.4 });
    const band = steel('#f0c24b');

    const body = new THREE.Group();
    root.add(body);
    add(body, box(7.6, 0.35, 1.5), dark, 0, 1, 0);
    // Cab at the front; the mortar fires backwards over the tail.
    add(body, profile([[1.7, 1.1], [1.7, 3.05], [2.9, 3.05], [3.35, 2.15], [4.15, 1.95], [4.2, 1.1]], 2.35), paint);
    add(body, box(0.06, 0.72, 1.9), glass, 3.18, 2.6, 0).rotation.z = 0.46;
    for (const side of [-1, 1]) {
        add(body, box(0.85, 0.65, 0.06), glass, 2.35, 2.55, side * 1.2);
        add(body, box(0.12, 0.26, 0.4), steel('#fff0c2', { emissive: '#ffd27a', emissiveIntensity: 1.2 }), 4.24, 1.6, side * 0.8);
        add(body, box(5, 0.55, 0.1), light, -1.25, 1.65, side * 1.2);
        add(body, box(0.9, 0.55, 0.12), band, -2.9, 1.65, side * 1.22);
        add(body, box(0.26, 0.9, 0.26), dark, -3.5, 0.65, side * 1.25);
    }
    add(body, box(5.2, 0.2, 2.4), paint, -1.25, 1.3, 0);
    add(body, box(1.2, 0.8, 1.9), light, 0.75, 1.85, 0);
    for (let i = 0; i < 4; i++) add(body, new THREE.CylinderGeometry(0.17, 0.17, 0.9, 8), band, 0.4 + (i % 2) * 0.5, 2.6, i < 2 ? -0.4 : 0.4);

    const spots = [];
    for (const side of [-1, 1]) for (const x of [-2.7, -1.45, 2.95]) spots.push([x, 0.62, side * 1.05]);
    const wheels = addWheels(body, spots, 0.62, 0.46, dark, light);

    const mount = new THREE.Group();
    mount.position.set(-1.6, 1.4, 0);
    body.add(mount);
    add(mount, new THREE.CylinderGeometry(0.85, 1, 0.3, 12), dark, 0, 0.1, 0);
    const barrel = new THREE.Group();
    barrel.position.y = 0.5;
    barrel.rotation.z = 0.52;
    mount.add(barrel);
    const pipe = new THREE.Group();
    barrel.add(pipe);
    add(pipe, new THREE.CylinderGeometry(0.27, 0.33, 3.5, 12), light, 0, 1.6, 0);
    add(pipe, new THREE.CylinderGeometry(0.35, 0.35, 0.35, 12), dark, 0, 3.25, 0);
    add(pipe, new THREE.CylinderGeometry(0.38, 0.38, 0.4, 12), dark, 0, 1.1, 0);
    for (const side of [-1, 1]) add(mount, box(0.3, 1.3, 0.16), paint, 0, 0.6, side * 0.5);

    return { root, body, wheels, wheelRadius: 0.62, pipe, muzzle: new THREE.Vector3(-3.4, 5, 0) };
}

export function buildShelter() {
    const root = new THREE.Group();
    const concrete = steel('#a39d90', { metalness: 0, roughness: 1 });
    const bags = steel('#bfa873', { metalness: 0, roughness: 1 });
    const net = steel('#5f7440', { metalness: 0, roughness: 1 });
    add(root, box(11.5, 0.7, 6.6), concrete, 0, 5.1, 0);
    add(root, box(11.5, 5, 0.6), concrete, 0, 2.4, -3);
    for (const x of [-5.3, 5.3]) add(root, box(0.8, 5, 0.8), concrete, x, 2.4, 2.8);
    for (let row = 0; row < 2; row++) {
        for (let i = 0; i < 9 - row; i++) add(root, box(1.15, 0.5, 0.85), bags, -5 + row * 0.6 + i * 1.25, 5.7 + row * 0.48, 2.6);
    }
    for (let i = 0; i < 16; i++) {
        const leaf = add(root, new THREE.IcosahedronGeometry(0.9, 0), net, -4.8 + (i % 8) * 1.4, 5.8, i < 8 ? -1.8 : 0.4);
        leaf.scale.y = 0.45;
        leaf.rotation.y = i;
    }
    return root;
}

export function buildShell() {
    const root = new THREE.Group();
    const metal = steel('#39423c');
    add(root, tube(0.2, 0.42, 1.5, 10), metal, 0, 0, 0);
    add(root, new THREE.ConeGeometry(0.42, 0.9, 10).rotateZ(-Math.PI / 2), steel('#f0c24b'), 1.1, 0, 0);
    for (const turn of [0, Math.PI / 2]) add(root, box(0.6, 1.1, 0.06).rotateX(turn), metal, -0.9, 0, 0);
    return root;
}
