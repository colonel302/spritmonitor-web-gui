// app-vehicle-3d.js — Stilisierte 3D-Limousine (dev-Alpha, 28.12.)
// Three.js procedural sedan: Box-Geometrie, konfigurierbare Farbe, OrbitControls.
// GLB-Slot offen (später: static/models/vehicle.glb mit GLTFLoader).
(function() {
    'use strict';

    const container = document.getElementById('vehicle-3d');
    if (!container || typeof THREE === 'undefined') return;

    // Szene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f1117);

    // Kamera
    const camera = new THREE.PerspectiveCamera(50, container.clientWidth / container.clientHeight, 0.1, 100);
    camera.position.set(5, 3, 8);
    camera.lookAt(0, 0.5, 0);

    // Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // OrbitControls
    const controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.minDistance = 4;
    controls.maxDistance = 15;
    controls.maxPolarAngle = Math.PI / 2.1;

    // Beleuchtung
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight.position.set(5, 8, 5);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 2048;
    dirLight.shadow.mapSize.height = 2048;
    dirLight.shadow.camera.left = -10;
    dirLight.shadow.camera.right = 10;
    dirLight.shadow.camera.top = 10;
    dirLight.shadow.camera.bottom = -10;
    scene.add(dirLight);

    const fillLight = new THREE.DirectionalLight(0x8888ff, 0.3);
    fillLight.position.set(-3, 4, -5);
    scene.add(fillLight);

    // Boden
    const groundGeo = new THREE.PlaneGeometry(20, 20);
    const groundMat = new THREE.MeshStandardMaterial({ color: 0x1a1d29, roughness: 0.8 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // Fahrzeug-Gruppe
    const car = new THREE.Group();
    scene.add(car);

    // Karosserie-Farbe (Standard: dunkles Blau; override via window.__CAR_PAINT__)
    const paintColor = window.__CAR_PAINT__ || 0x1e3a5f;
    const bodyMat = new THREE.MeshStandardMaterial({
        color: paintColor,
        metalness: 0.6,
        roughness: 0.3
    });

    // Fenster-Material
    const windowMat = new THREE.MeshStandardMaterial({
        color: 0x111111,
        metalness: 0.9,
        roughness: 0.1,
        transparent: true,
        opacity: 0.7
    });

    // Reifen-Material
    const tireMat = new THREE.MeshStandardMaterial({
        color: 0x1a1a1a,
        roughness: 0.9
    });

    // Chrom-Material (Stoßfänger, Scheinwerfer)
    const chromeMat = new THREE.MeshStandardMaterial({
        color: 0xcccccc,
        metalness: 0.95,
        roughness: 0.1
    });

    // --- Karosserie-Teile ---

    // Hauptkörper (unterer Teil)
    const bodyLower = new THREE.Mesh(
        new THREE.BoxGeometry(4.5, 0.6, 1.8),
        bodyMat
    );
    bodyLower.position.y = 0.5;
    bodyLower.castShadow = true;
    car.add(bodyLower);

    // Oberkarosserie (Kabine)
    const cabin = new THREE.Mesh(
        new THREE.BoxGeometry(2.8, 0.7, 1.7),
        bodyMat
    );
    cabin.position.set(-0.3, 1.1, 0);
    cabin.castShadow = true;
    car.add(cabin);

    // Motorhaube (vorne)
    const hood = new THREE.Mesh(
        new THREE.BoxGeometry(1.2, 0.15, 1.7),
        bodyMat
    );
    hood.position.set(1.8, 0.85, 0);
    hood.castShadow = true;
    car.add(hood);

    // Kofferraum (hinten)
    const trunk = new THREE.Mesh(
        new THREE.BoxGeometry(1.0, 0.15, 1.7),
        bodyMat
    );
    trunk.position.set(-1.9, 0.85, 0);
    trunk.castShadow = true;
    car.add(trunk);

    // --- Fenster ---
    const frontWindshield = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.6, 1.6),
        windowMat
    );
    frontWindshield.position.set(1.1, 1.1, 0);
    frontWindshield.rotation.z = -0.3;
    car.add(frontWindshield);

    const rearWindshield = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.6, 1.6),
        windowMat
    );
    rearWindshield.position.set(-1.7, 1.1, 0);
    rearWindshield.rotation.z = 0.3;
    car.add(rearWindshield);

    const sideWindowL = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 0.5, 0.05),
        windowMat
    );
    sideWindowL.position.set(-0.3, 1.1, 0.86);
    car.add(sideWindowL);

    const sideWindowR = sideWindowL.clone();
    sideWindowR.position.z = -0.86;
    car.add(sideWindowR);

    // --- Räder ---
    const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.25, 16);
    const wheelPositions = [
        [1.5, 0.35, 0.9],
        [1.5, 0.35, -0.9],
        [-1.5, 0.35, 0.9],
        [-1.5, 0.35, -0.9]
    ];
    wheelPositions.forEach(pos => {
        const wheel = new THREE.Mesh(wheelGeo, tireMat);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(...pos);
        wheel.castShadow = true;
        car.add(wheel);

        // Felge ( Chrom-Scheibe)
        const rim = new THREE.Mesh(
            new THREE.CylinderGeometry(0.2, 0.2, 0.26, 16),
            chromeMat
        );
        rim.rotation.x = Math.PI / 2;
        rim.position.set(...pos);
        car.add(rim);
    });

    // --- Scheinwerfer + Rücklichter ---
    const headlightGeo = new THREE.SphereGeometry(0.12, 8, 8);
    const headlightL = new THREE.Mesh(headlightGeo, chromeMat);
    headlightL.position.set(2.25, 0.6, 0.6);
    car.add(headlightL);
    const headlightR = headlightL.clone();
    headlightR.position.z = -0.6;
    car.add(headlightR);

    const taillightGeo = new THREE.BoxGeometry(0.08, 0.15, 0.3);
    const taillightMat = new THREE.MeshStandardMaterial({
        color: 0xff0000,
        emissive: 0x330000,
        roughness: 0.3
    });
    const taillightL = new THREE.Mesh(taillightGeo, taillightMat);
    taillightL.position.set(-2.4, 0.6, 0.6);
    car.add(taillightL);
    const taillightR = taillightL.clone();
    taillightR.position.z = -0.6;
    car.add(taillightR);

    // --- Stoßfänger ---
    const bumperFront = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.3, 1.8),
        chromeMat
    );
    bumperFront.position.set(2.3, 0.4, 0);
    car.add(bumperFront);

    const bumperRear = bumperFront.clone();
    bumperRear.position.x = -2.3;
    car.add(bumperRear);

    // Animation
    function animate() {
        requestAnimationFrame(animate);
        controls.update();
        renderer.render(scene, camera);
    }
    animate();

    // Responsive
    window.addEventListener('resize', () => {
        camera.aspect = container.clientWidth / container.clientHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(container.clientWidth, container.clientHeight);
    });

    // GLB-Slot-Hinweis (konsole)
    if (window.__CAR_GLB_URL__) {
        console.log('3D-Widget: GLB-Loader folgt (window.__CAR_GLB_URL__ gesetzt, aber noch nicht implementiert).');
    }
})();