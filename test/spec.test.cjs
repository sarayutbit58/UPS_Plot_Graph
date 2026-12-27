const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const calculations = require('../calculations.js');
const specApi = require('../spec.js');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const currentUpsSearchInputSource = html.slice(
    html.indexOf('function currentUpsSearchInput()'),
    html.indexOf('function renderUpsSearchSpec()'),
);

function pageSearchInput({ mode, source, runtimeAh, curve }) {
    const values = {
        backupTimeMin: '60',
        runtimeBatteryAh: String(runtimeAh),
        runtimeVoltage: '12',
        runtimeEfficiency: '85',
        runtimeCurveModel: curve ? curve.model : '',
        runtimeCurveBatteryConfig: curve ? curve.batteryConfig : '',
    };
    const context = vm.createContext({
        currentMode: mode,
        runtimeSource: source,
        runtimeCurve: curve,
        loadInputValid: true,
        calculatedData: {
            totalLoad: 200,
            totalPlugs: 1,
            batteryAh: 19.607844,
            voltage: 12,
            efficiency: 85,
            runtime: runtimeAh === 7 ? 21.42 : 60,
            forecastWatt: 0,
        },
        document: {
            getElementById(id) { return { value: values[id] }; },
        },
    });
    return vm.runInContext(`${currentUpsSearchInputSource}; currentUpsSearchInput()`, context);
}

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
    assert.doesNotMatch(spec.copyText, /กลุ่ม:/);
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

test('manual 7 Ah runtime names that battery and still shows the capacity required for 60 minutes', () => {
    const requiredAh = calculations.calculateBatteryAh(200, 60, 12, 85);
    const runtimeMinutes = calculations.calculateRuntimeMinutes(7, 12, 85, 200);
    const spec = specApi.buildUpsSearchSpec(readyInput({
        totalPlugs: 1,
        batteryAh: requiredAh,
        runtimeMinutes,
        runtimeBatteryAh: 7,
        runtimeVoltage: 12,
        runtimeEfficiency: 85,
    }));

    assert.equal(requiredAh, 19.607844);
    assert.equal(runtimeMinutes, 21.42);
    assert.equal(spec.batteryAh, 19.607844);
    assert.equal(spec.estimatedRuntimeMinutes, 21.42);
    assert.match(spec.copyText, /19\.607844 Ah/);
    assert.match(spec.copyText, /7 Ah/);
    assert.match(spec.copyText, /21\.42 นาที/);
    const runtimeLine = spec.copyText.split('\n').find(line => line.includes('21.42'));
    assert.ok(runtimeLine);
    assert.match(runtimeLine, /7 Ah/);
    assert.doesNotMatch(runtimeLine, /19\.607844/);
    const requiredLine = spec.copyText.split('\n').find(line => line.includes('19.607844'));
    assert.ok(requiredLine);
    assert.match(requiredLine, /ต้องการ|60 นาที/);
    assert.equal(spec.rows.some(item => /7 Ah/.test(item.value) || /7 Ah/.test(item.label)), true);
});

test('default runtime inputs keep one battery capacity row and do not add a second Ah line', () => {
    const requiredAh = calculations.calculateBatteryAh(200, 60, 12, 85);
    const spec = specApi.buildUpsSearchSpec(readyInput({
        batteryAh: requiredAh,
        runtimeMinutes: 60,
        runtimeBatteryAh: requiredAh,
        runtimeVoltage: 12,
        runtimeEfficiency: 85,
    }));

    const ahLines = spec.copyText.split('\n').filter(line => /Ah/.test(line));
    assert.equal(ahLines.length, 1);
    assert.match(ahLines[0], /19\.607844 Ah/);
    assert.doesNotMatch(spec.copyText, /7 Ah/);
    assert.equal(spec.rows.filter(item => /Ah/.test(item.value)).length, 1);
});

test('enterprise runtime voltage and efficiency are named on the calculated runtime', () => {
    const runtimeMinutes = calculations.calculateRuntimeMinutes(7, 24, 90, 200);
    const spec = specApi.buildUpsSearchSpec(readyInput({
        batteryAh: 19.607844,
        voltage: 12,
        efficiency: 85,
        runtimeMinutes,
        runtimeBatteryAh: 7,
        runtimeVoltage: 24,
        runtimeEfficiency: 90,
    }));

    assert.equal(runtimeMinutes, 45.36);
    const runtimeLine = spec.copyText.split('\n').find(line => line.includes(String(runtimeMinutes)));
    assert.ok(runtimeLine);
    assert.match(runtimeLine, /7 Ah/);
    assert.match(runtimeLine, /24 V/);
    assert.match(runtimeLine, /90%/);
    assert.match(spec.copyText, /19\.607844 Ah/);
    assert.match(spec.copyText, /12 V/);
    assert.match(spec.copyText, /85%/);
});

test('manufacturer curve runtime names the curve battery and keeps the required Ah identifiable', () => {
    const spec = specApi.buildUpsSearchSpec(readyInput({
        runtimeSource: 'manufacturer',
        runtimeMinutes: 48,
        batteryAh: 19.607844,
        runtimeCurveModel: 'GXE 1000',
        runtimeCurveBatteryConfig: 'ชุดภายใน 24 V',
    }));

    const runtimeLine = spec.copyText.split('\n').find(line => line.includes('48'));
    assert.ok(runtimeLine);
    assert.match(runtimeLine, /GXE 1000/);
    assert.match(runtimeLine, /ชุดภายใน 24 V/);
    assert.doesNotMatch(runtimeLine, /19\.607844/);
    assert.match(spec.copyText, /19\.607844 Ah/);
    assert.equal(spec.rows.some(item => /GXE 1000/.test(item.value) || /GXE 1000/.test(item.label)), true);
    const voltageLine = spec.copyText.split('\n').find(line => line.includes('12 V'));
    const efficiencyLine = spec.copyText.split('\n').find(line => line.includes('85%'));
    assert.ok(voltageLine);
    assert.ok(efficiencyLine);
    assert.match(voltageLine, /ความจุที่ต้องการ/);
    assert.match(efficiencyLine, /ความจุที่ต้องการ/);
    assert.doesNotMatch(runtimeLine, /12 V/);
});

test('basic mode after a manufacturer curve describes the formula runtime that was computed', () => {
    const input = pageSearchInput({
        mode: 'basic',
        source: 'manufacturer',
        runtimeAh: 19.607844,
        curve: { model: 'GXE 1000', batteryConfig: 'ชุดภายใน 24 V' },
    });
    const spec = specApi.buildUpsSearchSpec(input);

    assert.equal(input.runtimeSource, 'formula');
    assert.equal(spec.estimatedRuntimeMinutes, 60);
    assert.match(spec.copyText, /60 นาที/);
    assert.doesNotMatch(spec.copyText, /จากกราฟ/);
    assert.doesNotMatch(spec.copyText, /GXE 1000/);
    assert.match(spec.copyText, /แรงดันแบตเตอรี่: 12 V/);
    assert.doesNotMatch(spec.copyText, /แรงดันที่ใช้คำนวณความจุที่ต้องการ/);
});

test('basic mode after a manufacturer curve still names a manual 7 Ah formula battery', () => {
    const input = pageSearchInput({
        mode: 'basic',
        source: 'manufacturer',
        runtimeAh: 7,
        curve: { model: 'GXE 1000', batteryConfig: 'ชุดภายใน 24 V' },
    });
    const spec = specApi.buildUpsSearchSpec(input);
    const runtimeLine = spec.copyText.split('\n').find(line => line.includes('21.42'));

    assert.equal(input.runtimeSource, 'formula');
    assert.ok(runtimeLine);
    assert.match(runtimeLine, /7 Ah/);
    assert.doesNotMatch(runtimeLine, /จากกราฟ/);
    assert.match(spec.copyText, /19\.607844 Ah/);
});

test('enterprise manufacturer curve still names the imported curve after the source is selected', () => {
    const input = pageSearchInput({
        mode: 'enterprise',
        source: 'manufacturer',
        runtimeAh: 19.607844,
        curve: { model: 'GXE 1000', batteryConfig: 'ชุดภายใน 24 V' },
    });
    input.runtimeMinutes = 30;
    const spec = specApi.buildUpsSearchSpec(input);
    const runtimeLine = spec.copyText.split('\n').find(line => line.includes('30'));

    assert.equal(input.runtimeSource, 'manufacturer');
    assert.ok(runtimeLine);
    assert.match(runtimeLine, /GXE 1000/);
    assert.match(runtimeLine, /ชุดภายใน 24 V/);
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
    const voltageLine = spec.copyText.split('\n').find(item => item.includes('แรงดัน'));
    const efficiencyLine = spec.copyText.split('\n').find(item => item.includes('สมมติฐานประสิทธิภาพ'));
    assert.ok(voltageLine);
    assert.ok(efficiencyLine);
    assert.doesNotMatch(voltageLine, /ค่าประมาณ/);
    assert.doesNotMatch(efficiencyLine, /ค่าประมาณ/);
    assert.equal(forbiddenCatalogLanguage(spec.copyText), false);
});
