const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const calculations = require('../calculations.js');
const specApi = require('../spec.js');

function readyInput(overrides = {}) {
    return {
        loadValid: true,
        totalLoadW: 200,
        totalPlugs: 2,
        backupTimeMin: 60,
        batteryAh: 23.529412,
        voltage: 12,
        efficiency: 85,
        runtimeMinutes: 60,
        runtimeSource: 'formula',
        forecastWatt: 0,
        ...overrides,
    };
}

function forbiddenCatalogLanguage(text) {
    return /sku|catalog|แคตตาล็อก|price|ราคา|thb|บาท|\/api/i.test(text);
}

test('200 W load builds a ready search spec from existing VA, outlet, and runtime math', () => {
    const spec = specApi.buildUpsSearchSpec(readyInput());
    const outletPlan = calculations.planOutlets(2);

    assert.equal(spec.status, 'ready');
    assert.equal(spec.requiredWatts, 200);
    assert.equal(spec.loadVa, 250);
    assert.equal(spec.screeningVa, calculations.recommendUpsVA(200));
    assert.equal(spec.screeningVa, 400);
    assert.equal(spec.requiredOutlets, 2);
    assert.equal(spec.upsCount, outletPlan.requiredUpsCount);
    assert.equal(spec.outletsPerUps, outletPlan.outletsPerUps);
    assert.equal(spec.requiredRuntimeMinutes, 60);
    assert.equal(spec.estimatedRuntimeMinutes, 60);
    assert.equal(spec.batteryAh, 23.529412);
    assert.equal(spec.voltage, 12);
    assert.equal(spec.efficiency, 85);
    assert.match(spec.copyText, /200 W/);
    assert.match(spec.copyText, /250 VA/);
    assert.match(spec.copyText, /400 VA/);
    assert.match(spec.copyText, /2 รู/);
    assert.match(spec.copyText, /60 นาที/);
    assert.match(spec.copyText, /ค่าประมาณ/);
    assert.equal(forbiddenCatalogLanguage(spec.copyText), false);
    assert.equal(spec.rows.some(item => item.estimate && /ค่าประมาณ/.test(
        spec.copyText.split('\n').find(line => line.includes(item.label)) || '',
    )), true);
});

test('outlet plan follows planOutlets when plugs exceed one UPS', () => {
    const spec = specApi.buildUpsSearchSpec(readyInput({ totalPlugs: 13 }));
    const outletPlan = calculations.planOutlets(13);

    assert.equal(spec.requiredOutlets, 13);
    assert.equal(spec.upsCount, outletPlan.requiredUpsCount);
    assert.equal(spec.outletsPerUps, outletPlan.outletsPerUps);
    assert.match(spec.copyText, /13 รู/);
    assert.match(spec.copyText, /2 เครื่อง/);
});

test('empty load asks the user to enter devices before showing a spec', () => {
    const spec = specApi.buildUpsSearchSpec(readyInput({ totalLoadW: 0, totalPlugs: 0 }));

    assert.equal(spec.status, 'empty');
    assert.match(spec.message, /กรอก/);
    assert.equal(spec.requiredWatts, null);
    assert.equal(spec.screeningVa, null);
    assert.equal(spec.rows.length, 0);
    assert.equal(forbiddenCatalogLanguage(spec.message + spec.copyText), false);
});

test('invalid load asks the user to fix the device list', () => {
    const spec = specApi.buildUpsSearchSpec(readyInput({ loadValid: false, totalLoadW: 200 }));

    assert.equal(spec.status, 'invalid');
    assert.match(spec.message, /แก้/);
    assert.equal(spec.requiredWatts, null);
    assert.equal(spec.copyText, spec.message);
    assert.equal(forbiddenCatalogLanguage(spec.message), false);
});

test('uncomputable screening VA is reported in Thai instead of a made-up number', () => {
    const spec = specApi.buildUpsSearchSpec(readyInput({ totalLoadW: 1e308 }));

    assert.equal(spec.status, 'ready');
    assert.equal(spec.screeningVa, null);
    assert.equal(calculations.recommendUpsVA(1e308), null);
    assert.match(spec.copyText, /คำนวณ VA คัดกรองไม่ได้/);
    assert.doesNotMatch(spec.copyText, /VA ขึ้นไป/);
});

test('static calculator files make no backend requests and do not load catalog clients', () => {
    const files = ['index.html', 'calculations.js', 'spec.js'].map(name =>
        fs.readFileSync(path.join(__dirname, '..', name), 'utf8'));
    for (const source of files) {
        assert.equal(source.includes('fetch('), false);
        assert.equal(source.includes('/api/'), false);
        assert.equal(source.includes('catalog.js'), false);
        assert.equal(source.includes('optimization.js'), false);
    }
});

test('copy text labels battery and runtime as estimates, and keeps voltage as a setting', () => {
    const spec = specApi.buildUpsSearchSpec(readyInput({
        runtimeSource: 'manufacturer',
        runtimeMinutes: 48,
        batteryAh: 18,
    }));

    for (const label of ['Runtime ที่คำนวณได้', 'ความจุแบตเตอรี่']) {
        const line = spec.copyText.split('\n').find(item => item.includes(label));
        assert.ok(line, label);
        assert.match(line, /ค่าประมาณ/);
    }
    const voltageLine = spec.copyText.split('\n').find(item => item.includes('แรงดันแบตเตอรี่'));
    const efficiencyLine = spec.copyText.split('\n').find(item => item.includes('สมมติฐานประสิทธิภาพ UPS'));
    assert.ok(voltageLine);
    assert.ok(efficiencyLine);
    assert.doesNotMatch(voltageLine, /ค่าประมาณ/);
    assert.doesNotMatch(efficiencyLine, /ค่าประมาณ/);
    assert.equal(forbiddenCatalogLanguage(spec.copyText), false);
});
