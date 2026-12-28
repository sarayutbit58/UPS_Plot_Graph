const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const calculations = require('../calculations.js');
const specApi = require('../spec.js');

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');

const groups = [
    { id: 'g1', name: 'ห้องเซิร์ฟเวอร์' },
    { id: 'g2', name: 'กล้องวงจรปิด' },
];
const devices = [
    { name: 'Server', load: 100, unit: 'W', quantity: 1, plugs: 2, groupId: 'g1' },
    { name: 'Camera', load: 50, unit: 'W', quantity: 2, plugs: 1, groupId: 'g2' },
];

function groupedInput(overrides = {}) {
    return {
        loadValid: true,
        devices,
        groups,
        forecastValue: 0,
        forecastUnit: '%',
        backupTimeMin: 60,
        voltage: 12,
        efficiency: 85,
        runtimeVoltage: 12,
        runtimeEfficiency: 85,
        runtimeSource: 'formula',
        runtimeBatteryAh: null,
        runtimeBatteryWasAutoFilled: true,
        ...overrides,
    };
}

function specFor(results, groupId) {
    return results.find(item => item.groupId === groupId).spec;
}

test('two groups with different loads produce specs from only that group\'s devices', () => {
    const results = specApi.buildGroupedUpsSearchSpecs(groupedInput());
    const server = specFor(results, 'g1');
    const cameras = specFor(results, 'g2');
    const serverAh = calculations.calculateBatteryAh(100, 60, 12, 85);
    const cameraAh = calculations.calculateBatteryAh(100, 60, 12, 85);
    const siteAh = calculations.calculateBatteryAh(200, 60, 12, 85);

    assert.equal(results.length, 2);
    assert.equal(results[0].groupName, 'ห้องเซิร์ฟเวอร์');
    assert.equal(results[1].groupName, 'กล้องวงจรปิด');
    assert.equal(server.status, 'ready');
    assert.equal(cameras.status, 'ready');
    assert.equal(server.requiredWatts, 100);
    assert.equal(cameras.requiredWatts, 100);
    assert.equal(server.loadVa, 125);
    assert.equal(cameras.loadVa, 125);
    assert.equal(server.screeningVa, calculations.recommendUpsVA(100));
    assert.equal(cameras.screeningVa, calculations.recommendUpsVA(100));
    assert.equal(server.requiredOutlets, 2);
    assert.equal(cameras.requiredOutlets, 2);
    assert.equal(server.batteryAh, serverAh);
    assert.equal(cameras.batteryAh, cameraAh);
    assert.notEqual(server.batteryAh, siteAh);
    assert.equal(server.estimatedRuntimeMinutes, 60);
    assert.equal(cameras.estimatedRuntimeMinutes, 60);
    assert.match(server.copyText, /100 W/);
    assert.match(cameras.copyText, /100 W/);
    assert.match(server.copyText, /กลุ่ม: ห้องเซิร์ฟเวอร์/);
    assert.match(cameras.copyText, /กลุ่ม: กล้องวงจรปิด/);
    assert.doesNotMatch(server.copyText, /200 W/);
    assert.doesNotMatch(cameras.copyText, /200 W/);
    assert.doesNotMatch(server.copyText, /กล้องวงจรปิด/);
    assert.doesNotMatch(cameras.copyText, /ห้องเซิร์ฟเวอร์/);
});

test('unequal group loads keep watts, VA, outlets, Ah, and runtime on that group only', () => {
    const unequal = [
        { name: 'Server', load: 120, unit: 'W', plugs: 3, groupId: 'g1' },
        { name: 'Camera', load: 40, unit: 'W', plugs: 1, groupId: 'g2' },
    ];
    const results = specApi.buildGroupedUpsSearchSpecs(groupedInput({ devices: unequal }));
    const server = specFor(results, 'g1');
    const camera = specFor(results, 'g2');

    assert.equal(server.requiredWatts, 120);
    assert.equal(camera.requiredWatts, 40);
    assert.equal(server.loadVa, 150);
    assert.equal(camera.loadVa, 50);
    assert.equal(server.screeningVa, calculations.recommendUpsVA(120));
    assert.equal(camera.screeningVa, calculations.recommendUpsVA(40));
    assert.equal(server.requiredOutlets, 3);
    assert.equal(camera.requiredOutlets, 1);
    assert.equal(server.batteryAh, calculations.calculateBatteryAh(120, 60, 12, 85));
    assert.equal(camera.batteryAh, calculations.calculateBatteryAh(40, 60, 12, 85));
    assert.equal(server.estimatedRuntimeMinutes, 60);
    assert.equal(camera.estimatedRuntimeMinutes, 60);
    assert.notEqual(server.requiredWatts, 160);
    assert.notEqual(camera.requiredWatts, 160);
});

test('a group spec runtime is not the site runtime when loads differ', () => {
    const unequal = [
        { name: 'Server', load: 100, unit: 'W', plugs: 1, groupId: 'g1' },
        { name: 'Camera', load: 300, unit: 'W', plugs: 1, groupId: 'g2' },
    ];
    const siteRuntime = calculations.calculateRuntimeMinutes(
        calculations.calculateBatteryAh(400, 60, 12, 85), 12, 85, 400,
    );
    const results = specApi.buildGroupedUpsSearchSpecs(groupedInput({
        devices: unequal,
        runtimeBatteryAh: calculations.calculateBatteryAh(400, 60, 12, 85),
        runtimeBatteryWasAutoFilled: true,
    }));
    const server = specFor(results, 'g1');
    const camera = specFor(results, 'g2');
    const wrongServerRuntime = calculations.calculateRuntimeMinutes(
        calculations.calculateBatteryAh(400, 60, 12, 85), 12, 85, 100,
    );

    assert.equal(siteRuntime, 60);
    assert.equal(server.estimatedRuntimeMinutes, 60);
    assert.equal(camera.estimatedRuntimeMinutes, 60);
    assert.notEqual(server.estimatedRuntimeMinutes, wrongServerRuntime);
    assert.notEqual(camera.estimatedRuntimeMinutes, calculations.calculateRuntimeMinutes(
        calculations.calculateBatteryAh(400, 60, 12, 85), 12, 85, 300,
    ));
});

test('auto-filled site Ah is not used as a group runtime battery', () => {
    const unequal = [
        { name: 'Server', load: 100, unit: 'W', plugs: 1, groupId: 'g1' },
        { name: 'Switch', load: 300, unit: 'W', plugs: 1, groupId: 'g2' },
    ];
    const siteAh = calculations.calculateBatteryAh(400, 60, 12, 85);
    const groupAh = calculations.calculateBatteryAh(100, 60, 12, 85);
    const results = specApi.buildGroupedUpsSearchSpecs(groupedInput({
        devices: unequal,
        runtimeBatteryAh: siteAh,
        runtimeBatteryWasAutoFilled: true,
    }));
    const server = specFor(results, 'g1');

    assert.equal(server.batteryAh, groupAh);
    assert.notEqual(server.batteryAh, siteAh);
    assert.equal(server.estimatedRuntimeMinutes, calculations.calculateRuntimeMinutes(groupAh, 12, 85, 100));
    assert.notEqual(server.estimatedRuntimeMinutes, calculations.calculateRuntimeMinutes(siteAh, 12, 85, 100));
    assert.match(server.copyText, new RegExp(`${groupAh} Ah`));
    assert.doesNotMatch(server.copyText, new RegExp(`${siteAh} Ah`));
});

test('manual Ah runtime for a group uses that group\'s load and that group\'s battery', () => {
    const unequal = [
        { name: 'Server', load: 100, unit: 'W', plugs: 1, groupId: 'g1' },
        { name: 'Switch', load: 300, unit: 'W', plugs: 1, groupId: 'g2' },
    ];
    const results = specApi.buildGroupedUpsSearchSpecs(groupedInput({
        devices: unequal,
        groups: [
            { id: 'g1', name: 'ห้องเซิร์ฟเวอร์', runtimeBatteryAh: 7, runtimeSource: 'formula' },
            { id: 'g2', name: 'กล้องวงจรปิด', runtimeBatteryAh: 7, runtimeSource: 'formula' },
        ],
        runtimeBatteryWasAutoFilled: false,
    }));
    const server = specFor(results, 'g1');
    const network = specFor(results, 'g2');
    const serverRuntime = calculations.calculateRuntimeMinutes(7, 12, 85, 100);
    const networkRuntime = calculations.calculateRuntimeMinutes(7, 12, 85, 300);
    const siteRuntime = calculations.calculateRuntimeMinutes(7, 12, 85, 400);

    assert.equal(server.estimatedRuntimeMinutes, serverRuntime);
    assert.equal(network.estimatedRuntimeMinutes, networkRuntime);
    assert.notEqual(server.estimatedRuntimeMinutes, siteRuntime);
    assert.notEqual(network.estimatedRuntimeMinutes, siteRuntime);
    const runtimeLine = server.copyText.split('\n').find(line => line.includes(String(serverRuntime)));
    assert.ok(runtimeLine);
    assert.match(runtimeLine, /7 Ah/);
});

test('manufacturer curve runtime for a group uses that group\'s load', () => {
    const unequal = [
        { name: 'Server', load: 150, unit: 'W', plugs: 1, groupId: 'g1' },
        { name: 'Switch', load: 250, unit: 'W', plugs: 1, groupId: 'g2' },
    ];
    const points = [
        { loadW: 100, runtimeMinutes: 60 },
        { loadW: 200, runtimeMinutes: 30 },
        { loadW: 400, runtimeMinutes: 15 },
    ];
    const results = specApi.buildGroupedUpsSearchSpecs(groupedInput({
        devices: unequal,
        runtimeSource: 'manufacturer',
        runtimeCurvePoints: points,
        runtimeCurveModel: 'GXE 1000',
        runtimeCurveBatteryConfig: 'ชุดภายใน 24 V',
        runtimeBatteryWasAutoFilled: true,
    }));
    const server = specFor(results, 'g1');
    const network = specFor(results, 'g2');
    const siteRuntime = calculations.calculateRuntimeFromCurve(points, 400);

    assert.equal(server.estimatedRuntimeMinutes, calculations.calculateRuntimeFromCurve(points, 150));
    assert.equal(network.estimatedRuntimeMinutes, calculations.calculateRuntimeFromCurve(points, 250));
    assert.equal(server.estimatedRuntimeMinutes, 45);
    assert.equal(network.estimatedRuntimeMinutes, 26.25);
    assert.notEqual(server.estimatedRuntimeMinutes, siteRuntime);
    assert.notEqual(network.estimatedRuntimeMinutes, siteRuntime);
    assert.match(server.copyText, /GXE 1000/);
});

test('forecast percent applies to each group load and forecast watts split by group device load', () => {
    const unequal = [
        { name: 'Server', load: 100, unit: 'W', plugs: 1, groupId: 'g1' },
        { name: 'Switch', load: 300, unit: 'W', plugs: 1, groupId: 'g2' },
    ];
    const percent = calculations.calculateGroupedLoadBreakdown(unequal, groups, 10, '%');
    assert.equal(percent.groups[0].deviceLoad, 100);
    assert.equal(percent.groups[0].forecastWatt, 10);
    assert.equal(percent.groups[0].totalLoad, 110);
    assert.equal(percent.groups[1].deviceLoad, 300);
    assert.equal(percent.groups[1].forecastWatt, 30);
    assert.equal(percent.groups[1].totalLoad, 330);
    assert.equal(percent.site.totalLoad, 440);

    const watts = calculations.calculateGroupedLoadBreakdown(unequal, groups, 40, 'W');
    assert.equal(watts.site.forecastWatt, 40);
    assert.equal(watts.groups[0].forecastWatt, 10);
    assert.equal(watts.groups[1].forecastWatt, 30);
    assert.equal(watts.groups[0].totalLoad + watts.groups[1].totalLoad, watts.site.totalLoad);

    const withEmpty = calculations.calculateGroupedLoadBreakdown(
        [{ name: 'Server', load: 100, unit: 'W', plugs: 1, groupId: 'g1' }],
        groups,
        40,
        'W',
    );
    assert.equal(withEmpty.groups[0].forecastWatt, 40);
    assert.equal(withEmpty.groups[1].deviceLoad, 0);
    assert.equal(withEmpty.groups[1].forecastWatt, 0);
});

test('watt forecast shares stay proportional for three or more equal groups and never go negative', () => {
    const threeGroups = [
        { id: 'g1', name: 'A' },
        { id: 'g2', name: 'B' },
        { id: 'g3', name: 'C' },
    ];
    const threeDevices = threeGroups.map(group => ({
        name: group.name, load: 100, unit: 'W', plugs: 1, groupId: group.id,
    }));
    const three = calculations.calculateGroupedLoadBreakdown(threeDevices, threeGroups, 40, 'W');
    assert.deepEqual(three.groups.map(group => group.forecastWatt), [13.333333, 13.333333, 13.333334]);
    assert.equal(three.groups.reduce((sum, group) => sum + group.forecastWatt, 0), 40);
    assert.equal(three.groups.every(group => group.forecastWatt >= 0), true);
    assert.deepEqual(three.groups.map(group => group.totalLoad), [113.333333, 113.333333, 113.333334]);

    const fourGroups = [
        { id: 'g1', name: 'A' },
        { id: 'g2', name: 'B' },
        { id: 'g3', name: 'C' },
        { id: 'g4', name: 'D' },
    ];
    const fourDevices = fourGroups.map(group => ({
        name: group.name, load: 100, unit: 'W', plugs: 1, groupId: group.id,
    }));
    const four = calculations.calculateGroupedLoadBreakdown(fourDevices, fourGroups, 40, 'W');
    assert.equal(four.groups.every(group => group.forecastWatt >= 0), true);
    assert.equal(four.groups.reduce((sum, group) => sum + group.forecastWatt, 0), 40);
    assert.deepEqual(four.groups.map(group => group.forecastWatt), [10, 10, 10, 10]);
});

test('a manual runtime battery on one group does not change another group runtime', () => {
    const unequal = [
        { name: 'Server', load: 120, unit: 'W', plugs: 1, groupId: 'g1' },
        { name: 'Camera', load: 40, unit: 'W', plugs: 1, groupId: 'g2' },
    ];
    const results = specApi.buildGroupedUpsSearchSpecs(groupedInput({
        devices: unequal,
        groups: [
            { id: 'g1', name: 'ห้องเซิร์ฟเวอร์', runtimeBatteryAh: 7, runtimeSource: 'formula' },
            { id: 'g2', name: 'กล้องวงจรปิด', runtimeBatteryAh: null, runtimeSource: 'formula' },
        ],
        runtimeBatteryWasAutoFilled: false,
    }));
    const server = specFor(results, 'g1');
    const camera = specFor(results, 'g2');
    const serverRuntime = calculations.calculateRuntimeMinutes(7, 12, 85, 120);
    const cameraAh = calculations.calculateBatteryAh(40, 60, 12, 85);
    const cameraRuntime = calculations.calculateRuntimeMinutes(cameraAh, 12, 85, 40);

    assert.equal(server.estimatedRuntimeMinutes, serverRuntime);
    assert.equal(camera.estimatedRuntimeMinutes, cameraRuntime);
    assert.notEqual(camera.estimatedRuntimeMinutes, calculations.calculateRuntimeMinutes(7, 12, 85, 40));
    assert.match(server.copyText, /7 Ah/);
    assert.doesNotMatch(camera.copyText, /7 Ah/);
});

test('an empty group shows an unready spec instead of the site spec', () => {
    const results = specApi.buildGroupedUpsSearchSpecs(groupedInput({
        devices: [{ name: 'Server', load: 200, unit: 'W', plugs: 1, groupId: 'g1' }],
    }));
    const empty = specFor(results, 'g2');
    assert.equal(empty.status, 'empty');
    assert.equal(empty.requiredWatts, null);
    assert.doesNotMatch(empty.copyText, /200 W/);
});

test('export and import round-trip groups and device assignments', () => {
    const exported = calculations.buildExportData({
        mode: 'enterprise',
        devices,
        groups,
        calculatedData: { forecastValue: 0, forecastUnit: '%', totalLoad: 200 },
        settings: { backupTime: 60, voltage: 12, efficiency: 85, runtimeBatteryAh: null },
    });
    assert.equal(exported.version, '1.8');
    assert.deepEqual(exported.groups, groups);
    assert.equal(exported.devices[0].groupId, 'g1');
    assert.equal(exported.devices[1].groupId, 'g2');

    const imported = calculations.normalizeImportData(calculations.parseImportJson(JSON.stringify(exported)));
    assert.deepEqual(imported.groups, groups);
    assert.equal(imported.devices[0].groupId, 'g1');
    assert.equal(imported.devices[1].groupId, 'g2');
});

test('no-group export omits groups and groupId and stays on 1.6 or 1.7', () => {
    const plain = calculations.buildExportData({
        devices: [{ name: 'Router', load: 120, unit: 'W', plugs: 1, groupId: 'g1' }],
        calculatedData: { forecastValue: 0, forecastUnit: '%' },
        settings: { backupTime: 60, voltage: 12, efficiency: 85, runtimeBatteryAh: null },
    });
    assert.equal(plain.version, '1.6');
    assert.equal(plain.groups, undefined);
    assert.equal(plain.devices[0].groupId, undefined);

    const plugs = calculations.buildExportData({
        devices: [{
            name: 'Server', load: 120, unit: 'W', plugs: 2, groupId: 'g1',
            plugGroups: [{ connector: 'IEC_C14', count: 2 }],
        }],
        calculatedData: { forecastValue: 0, forecastUnit: '%' },
        settings: { backupTime: 60, voltage: 12, efficiency: 85, runtimeBatteryAh: null },
    });
    assert.equal(plugs.version, '1.7');
    assert.equal(plugs.groups, undefined);
    assert.equal(plugs.devices[0].groupId, undefined);
});

test('old 1.6 and 1.7 payloads still import with no groups', () => {
    const legacy16 = calculations.normalizeImportData({
        version: '1.6',
        devices: [{ name: 'Old', load: 100, unit: 'W', plugs: 1, groupId: 'g1' }],
        calculatedData: {},
    });
    assert.deepEqual(legacy16.groups, []);
    assert.equal(legacy16.devices[0].groupId, undefined);

    const legacy17 = calculations.normalizeImportData({
        version: '1.7',
        mode: 'basic',
        devices: [{
            name: 'Server', load: 120, unit: 'W', plugs: 2,
            plugGroups: [{ connector: 'IEC_C14', count: 1 }, { connector: null, count: 1 }],
        }],
        calculatedData: {},
    });
    assert.deepEqual(legacy17.groups, []);
    assert.equal(legacy17.devices[0].plugGroups.length, 2);

    for (const version of [undefined, '1.2', '1.5']) {
        const imported = calculations.normalizeImportData({
            ...(version ? { version } : {}),
            devices: [{ name: 'Legacy', load: 80, unit: 'W', plugs: 1 }],
            calculatedData: {},
        });
        assert.deepEqual(imported.groups, []);
    }
});

test('import rejects unknown group ids, duplicate ids, empty names, and too many groups', () => {
    const base = {
        version: '1.8',
        devices: [{ name: 'Server', load: 100, unit: 'W', plugs: 1, groupId: 'g1' }],
        calculatedData: {},
        groups: [{ id: 'g1', name: 'ห้องเซิร์ฟเวอร์' }],
    };
    assert.equal(calculations.normalizeImportData(base).groups[0].id, 'g1');
    assert.throws(() => calculations.normalizeImportData({
        ...base,
        devices: [{ name: 'Server', load: 100, unit: 'W', plugs: 1, groupId: 'missing' }],
    }), { name: 'InvalidImportDataError' });
    assert.throws(() => calculations.normalizeImportData({
        ...base,
        groups: [{ id: 'g1', name: 'A' }, { id: 'g1', name: 'B' }],
    }), { name: 'InvalidImportDataError' });
    assert.throws(() => calculations.normalizeImportData({
        ...base,
        groups: [{ id: 'g1', name: '   ' }],
    }), { name: 'InvalidImportDataError' });
    assert.throws(() => calculations.normalizeImportData({
        ...base,
        groups: Array.from({ length: 21 }, (_, index) => ({ id: `g${index + 1}`, name: `กลุ่ม ${index + 1}` })),
        devices: [{ name: 'Server', load: 100, unit: 'W', plugs: 1, groupId: 'g1' }],
    }), { name: 'InvalidImportDataError' });
    assert.throws(() => calculations.normalizeImportData({
        ...base,
        version: '1.10',
    }), { name: 'InvalidImportDataError' });
});

test('grouped manufacturer-curve import accepts groups inside the curve even when the site total is outside', () => {
    const points = [
        { loadW: 100, runtimeMinutes: 60 },
        { loadW: 200, runtimeMinutes: 30 },
    ];
    const payload = {
        version: '1.8',
        mode: 'enterprise',
        runtimeSource: 'manufacturer',
        runtimeCurve: {
            model: 'GXE 1000', batteryConfig: 'internal', source: 'doc', conditions: '25C', points,
        },
        groups,
        devices: [
            { name: 'Server', load: 150, unit: 'W', plugs: 1, groupId: 'g1' },
            { name: 'Camera', load: 150, unit: 'W', plugs: 1, groupId: 'g2' },
        ],
        calculatedData: {},
        settings: { backupTime: 60, voltage: 12, efficiency: 85, runtimeBatteryAh: null },
    };
    assert.equal(calculations.calculateRuntimeFromCurve(points, 300), null);
    const imported = calculations.normalizeImportData(payload);
    assert.equal(imported.groups.length, 2);
    assert.equal(imported.devices[0].groupId, 'g1');

    assert.throws(() => calculations.normalizeImportData({
        ...payload,
        devices: [
            { name: 'Server', load: 50, unit: 'W', plugs: 1, groupId: 'g1' },
            { name: 'Camera', load: 150, unit: 'W', plugs: 1, groupId: 'g2' },
        ],
    }), { name: 'InvalidImportDataError' });
});

const curveFixture = {
    model: 'GXE 1000', batteryConfig: 'internal', source: 'doc', conditions: '25C',
    points: [{ loadW: 100, runtimeMinutes: 60 }, { loadW: 200, runtimeMinutes: 30 }],
};

function exportAndImport(payload) {
    const exported = calculations.buildExportData(payload);
    return { exported, imported: calculations.normalizeImportData(exported) };
}

test('ungrouped basic export keeps a stored manufacturer curve the way main does', () => {
    const exported = calculations.buildExportData({
        mode: 'basic',
        devices: [{ name: 'Router', load: 150, unit: 'W', plugs: 1 }],
        calculatedData: { forecastValue: 0, forecastUnit: '%' },
        settings: { backupTime: 60, voltage: 12, efficiency: 85, runtimeBatteryAh: null },
        runtimeSource: 'manufacturer',
        runtimeCurve: curveFixture,
    });
    assert.equal(exported.mode, 'basic');
    assert.equal(exported.runtimeSource, 'formula');
    assert.equal(exported.runtimeCurve.model, 'GXE 1000');
    assert.equal(exported.runtimeCurve.points.length, 2);
});

test('basic export succeeds when a group still carries a manufacturer curve and round-trips the formula runtime basic mode uses', () => {
    const { exported, imported } = exportAndImport({
        mode: 'basic',
        devices: [
            { name: 'A', load: 150, unit: 'W', plugs: 1, groupId: 'g1' },
            { name: 'B', load: 150, unit: 'W', plugs: 1, groupId: 'g2' },
        ],
        groups: [
            { id: 'g1', name: 'A', runtimeBatteryAh: null, runtimeSource: 'manufacturer', runtimeCurve: curveFixture },
            { id: 'g2', name: 'B', runtimeBatteryAh: null, runtimeSource: 'formula', runtimeCurve: null },
        ],
        calculatedData: { forecastValue: 0, forecastUnit: '%' },
        settings: { backupTime: 60, voltage: 12, efficiency: 85, runtimeBatteryAh: null },
        runtimeSource: 'formula',
        runtimeCurve: null,
    });
    assert.equal(exported.mode, 'basic');
    assert.equal(imported.groups[0].runtimeSource, 'formula');
    assert.equal(imported.groups[1].runtimeSource, 'formula');
    const specs = specApi.buildGroupedUpsSearchSpecs({
        loadValid: true,
        devices: imported.devices,
        groups: imported.groups,
        forecastValue: 0,
        forecastUnit: '%',
        backupTimeMin: 60,
        voltage: 12,
        efficiency: 85,
        runtimeVoltage: 12,
        runtimeEfficiency: 85,
    });
    assert.equal(specs[0].spec.estimatedRuntimeMinutes, 60);
    assert.equal(specs[1].spec.estimatedRuntimeMinutes, 60);
});

test('enterprise export ignores a hidden site curve when a formula group load sits outside it', () => {
    const { imported } = exportAndImport({
        mode: 'enterprise',
        devices: [
            { name: 'A', load: 150, unit: 'W', plugs: 1, groupId: 'g1' },
            { name: 'B', load: 300, unit: 'W', plugs: 1, groupId: 'g2' },
        ],
        groups: [
            { id: 'g1', name: 'A', runtimeBatteryAh: null, runtimeSource: 'manufacturer', runtimeCurve: curveFixture },
            { id: 'g2', name: 'B', runtimeBatteryAh: null, runtimeSource: 'formula', runtimeCurve: null },
        ],
        calculatedData: { forecastValue: 0, forecastUnit: '%' },
        settings: { backupTime: 60, voltage: 12, efficiency: 85, runtimeBatteryAh: null },
        runtimeSource: 'manufacturer',
        runtimeCurve: curveFixture,
    });
    assert.equal(imported.groups[0].runtimeSource, 'manufacturer');
    assert.equal(imported.groups[1].runtimeSource, 'formula');
    const specs = specApi.buildGroupedUpsSearchSpecs({
        loadValid: true,
        devices: imported.devices,
        groups: imported.groups,
        forecastValue: 0,
        forecastUnit: '%',
        backupTimeMin: 60,
        voltage: 12,
        efficiency: 85,
        runtimeVoltage: 12,
        runtimeEfficiency: 85,
    });
    assert.equal(specs[0].spec.estimatedRuntimeMinutes, 45);
    assert.equal(specs[1].spec.estimatedRuntimeMinutes, 60);
});

test('enterprise export succeeds when the leftover site source is manufacturer with no curve and groups use the formula', () => {
    const { exported, imported } = exportAndImport({
        mode: 'enterprise',
        devices: [
            { name: 'A', load: 150, unit: 'W', plugs: 1, groupId: 'g1' },
            { name: 'B', load: 150, unit: 'W', plugs: 1, groupId: 'g2' },
        ],
        groups: [
            { id: 'g1', name: 'A', runtimeBatteryAh: null, runtimeSource: 'formula', runtimeCurve: null },
            { id: 'g2', name: 'B', runtimeBatteryAh: null, runtimeSource: 'formula', runtimeCurve: null },
        ],
        calculatedData: { forecastValue: 0, forecastUnit: '%' },
        settings: { backupTime: 60, voltage: 12, efficiency: 85, runtimeBatteryAh: null },
        runtimeSource: 'manufacturer',
        runtimeCurve: null,
    });
    assert.equal(exported.runtimeSource, 'formula');
    assert.equal(exported.runtimeCurve, null);
    assert.equal(imported.groups.every(group => group.runtimeSource === 'formula'), true);
});

test('adding a group after an imported unsafe numeric id does not hang', () => {
    const source = html.slice(
        html.indexOf('function nextGroupId()'),
        html.indexOf('function normalizedGroupName('),
    );
    const context = vm.createContext({
        groups: [{ id: 'g9007199254740992', name: 'Imported' }],
        groupIdCounter: 0,
    });
    const nextId = vm.runInContext(`${source}; syncGroupIdCounter(); nextGroupId();`, context, { timeout: 200 });
    assert.equal(nextId, 'g1');
    assert.equal(context.groups.some(group => group.id === nextId), false);
});

test('no-group buildUpsSearchSpec results stay the same as the current single-load spec', () => {
    const input = {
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
    };
    const single = specApi.buildUpsSearchSpec(input);
    const grouped = specApi.buildGroupedUpsSearchSpecs({ ...input, groups: [], devices: [] });
    assert.equal(grouped.length, 1);
    assert.deepEqual(grouped[0].spec, single);
});

test('step 1 exposes Thai group controls and summary keeps a single spec panel for no-group use', () => {
    assert.match(html, /id="deviceGroupsPanel"/);
    assert.match(html, /เพิ่มกลุ่ม/);
    assert.match(html, /ลบกลุ่ม/);
    assert.match(html, /กลุ่ม UPS/);
    assert.match(html, /ยังไม่ได้เลือกกลุ่ม/);
    assert.match(html, /กรุณาเลือกกลุ่มให้ครบทุกอุปกรณ์ก่อนดำเนินการต่อ/);
    assert.match(html, /ทั้งไซต์/);
    assert.match(html, /id="upsSpecPanel"/);
    assert.match(html, /id="upsSpecCopyButton"/);
    assert.match(html, /id="groupUpsSpecPanels"/);
    assert.match(html, /id="groupBatteryResults"/);
    assert.match(html, /id="groupRuntimeResults"/);
    assert.match(html, /id="siteUpsOverview"/);
    assert.match(html, /id="siteUpsRecommendations"/);
    assert.match(html, /load_w,runtime_minutes/);
    assert.match(html, /id="runtimeCalculateButton"/);
    assert.match(html, /function restart\(\)[\s\S]*groups = \[\]/);
    assert.match(html, /function setMode\(/);
    assert.doesNotMatch(html.slice(html.indexOf('function setMode('), html.indexOf('function updateRuntimeSourceControls(')), /groups = \[\]/);
});
