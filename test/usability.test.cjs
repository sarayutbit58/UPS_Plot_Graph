const test = require('node:test');
const assert = require('node:assert/strict');
const calculations = require('../calculations.js');
const specApi = require('../spec.js');

const groups = [
    { id: 'g1', name: 'ห้องเซิร์ฟเวอร์' },
    { id: 'g2', name: 'กล้องวงจรปิด' },
    { id: 'g3', name: 'เครือข่าย' },
];
const devices = [
    { name: 'Server', load: 100, unit: 'W', plugs: 1, groupId: 'g1' },
    { name: 'Camera', load: 50, unit: 'W', quantity: 2, plugs: 1, groupId: 'g2' },
    { name: 'Switch', load: 40, unit: 'W', plugs: 1, groupId: 'g3' },
];

test('unused group overrides keep the previous three-group watt forecast split', () => {
    const before = calculations.calculateGroupedLoadBreakdown(devices, groups, 40, 'W');
    assert.equal(before.site.forecastWatt, 40);
    assert.equal(before.groups.reduce((sum, group) => sum + group.forecastWatt, 0), 40);
    assert.equal(before.site.totalLoad, before.site.deviceLoad + 40);
});

test('a group forecast override keeps that group off the shared site watt forecast', () => {
    const overridden = [
        { id: 'g1', name: 'ห้องเซิร์ฟเวอร์', forecastValue: 20, forecastUnit: 'W' },
        { id: 'g2', name: 'กล้องวงจรปิด' },
        { id: 'g3', name: 'เครือข่าย' },
    ];
    const result = calculations.calculateGroupedLoadBreakdown(devices, overridden, 40, 'W');
    assert.equal(result.groups[0].forecastWatt, 20);
    assert.equal(result.groups[0].totalLoad, 120);
    assert.equal(result.groups[1].forecastWatt + result.groups[2].forecastWatt, 40);
    assert.equal(result.site.forecastWatt, 60);
    assert.equal(result.site.totalLoad, result.site.deviceLoad + 60);
});

test('percent forecast override applies only to that group', () => {
    const overridden = [
        { id: 'g1', name: 'ห้องเซิร์ฟเวอร์', forecastValue: 10, forecastUnit: '%' },
        { id: 'g2', name: 'กล้องวงจรปิด' },
        { id: 'g3', name: 'เครือข่าย' },
    ];
    const result = calculations.calculateGroupedLoadBreakdown(devices, overridden, 0, '%');
    assert.equal(result.groups[0].forecastWatt, 10);
    assert.equal(result.groups[1].forecastWatt, 0);
    assert.equal(result.groups[2].forecastWatt, 0);
    assert.equal(result.site.forecastWatt, 10);
});

test('group backup time and voltage change that group Ah and runtime only', () => {
    const results = specApi.buildGroupedUpsSearchSpecs({
        loadValid: true,
        mode: 'enterprise',
        devices,
        groups: [
            { id: 'g1', name: 'ห้องเซิร์ฟเวอร์', backupTime: 30, voltage: 24 },
            { id: 'g2', name: 'กล้องวงจรปิด' },
            { id: 'g3', name: 'เครือข่าย' },
        ],
        forecastValue: 0,
        forecastUnit: '%',
        backupTimeMin: 60,
        voltage: 12,
        efficiency: 85,
        runtimeVoltage: 12,
        runtimeEfficiency: 85,
        runtimeBatteryWasAutoFilled: true,
    });
    const server = results.find(item => item.groupId === 'g1').spec;
    const camera = results.find(item => item.groupId === 'g2').spec;
    assert.equal(server.batteryAh, calculations.calculateBatteryAh(100, 30, 24, 85));
    assert.equal(camera.batteryAh, calculations.calculateBatteryAh(100, 60, 12, 85));
    assert.equal(server.voltage, 24);
    assert.equal(camera.voltage, 12);
    assert.equal(server.requiredRuntimeMinutes, 30);
    assert.equal(camera.requiredRuntimeMinutes, 60);
    assert.notEqual(server.batteryAh, camera.batteryAh);
});

test('basic mode ignores a stored group voltage override', () => {
    const results = specApi.buildGroupedUpsSearchSpecs({
        loadValid: true,
        mode: 'basic',
        devices,
        groups: [
            { id: 'g1', name: 'ห้องเซิร์ฟเวอร์', voltage: 48 },
            { id: 'g2', name: 'กล้องวงจรปิด' },
            { id: 'g3', name: 'เครือข่าย' },
        ],
        forecastValue: 0,
        forecastUnit: '%',
        backupTimeMin: 60,
        voltage: 12,
        efficiency: 85,
        runtimeVoltage: 12,
        runtimeEfficiency: 85,
        runtimeBatteryWasAutoFilled: true,
    });
    const server = results.find(item => item.groupId === 'g1').spec;
    assert.equal(server.voltage, 12);
    assert.equal(server.batteryAh, calculations.calculateBatteryAh(100, 60, 12, 85));
});

test('site name and group overrides round-trip on schema 1.9 and older files still import', () => {
    const exported = calculations.buildExportData({
        mode: 'enterprise',
        siteName: 'อาคาร A',
        devices,
        groups: [
            { id: 'g1', name: 'ห้องเซิร์ฟเวอร์', backupTime: 45, voltage: 24, forecastValue: 15, forecastUnit: 'W' },
            { id: 'g2', name: 'กล้องวงจรปิด' },
            { id: 'g3', name: 'เครือข่าย' },
        ],
        calculatedData: { forecastValue: 0, forecastUnit: '%', totalLoad: 240 },
        settings: { backupTime: 60, voltage: 12, efficiency: 85, runtimeBatteryAh: null },
    });
    assert.equal(exported.version, '1.9');
    assert.equal(exported.siteName, 'อาคาร A');
    assert.equal(exported.groups[0].backupTime, 45);
    assert.equal(exported.groups[0].voltage, 24);
    assert.equal(exported.groups[0].forecastValue, 15);
    const imported = calculations.normalizeImportData(exported);
    assert.equal(imported.siteName, 'อาคาร A');
    assert.equal(imported.groups[0].backupTime, 45);
    assert.equal(imported.groups[0].voltage, 24);
    assert.equal(imported.groups[0].forecastUnit, 'W');

    const legacy = calculations.normalizeImportData({
        version: '1.8',
        devices: [
            { name: 'Server', load: 100, unit: 'W', plugs: 1, groupId: 'g1' },
            { name: 'Camera', load: 50, unit: 'W', plugs: 1, groupId: 'g2' },
        ],
        groups: [{ id: 'g1', name: 'ห้องเซิร์ฟเวอร์' }, { id: 'g2', name: 'กล้องวงจรปิด' }],
        calculatedData: {},
    });
    assert.equal(legacy.siteName, '');
    assert.equal(legacy.groups[0].backupTime, undefined);
});

test('pasted spreadsheet rows use the same load validation as manual entry', () => {
    const parsed = calculations.parsePastedDevices(
        'ชื่อ\tจำนวน\tกำลังไฟ\nRouter\t1\t120\nBad\t0\t50\nSwitch\t2\t40',
        { existingCount: 0 },
    );
    assert.equal(parsed.accepted.length, 2);
    assert.equal(parsed.accepted[0].name, 'Router');
    assert.equal(parsed.accepted[0].load, 120);
    assert.equal(parsed.accepted[1].quantity, 2);
    assert.equal(parsed.rejected.length, 1);
    assert.equal(parsed.rejected[0].row, 3);
    assert.match(parsed.rejected[0].message, /ไม่ถูกต้อง/);
});

test('pasted grouped rows reject unknown groups and keep valid rows', () => {
    const parsed = calculations.parsePastedDevices(
        'Camera,2,50,W,1,กล้องวงจรปิด\nGhost,1,10,W,1,ไม่มีกลุ่มนี้',
        { groups, existingCount: 1, defaultGroupId: 'g1' },
    );
    assert.equal(parsed.accepted.length, 1);
    assert.equal(parsed.accepted[0].groupId, 'g2');
    assert.equal(parsed.rejected.length, 1);
    assert.match(parsed.rejected[0].message, /ไม่พบกลุ่ม/);
});

test('corrupt draft JSON does not throw', () => {
    assert.equal(calculations.parseDraftJson('{'), null);
    assert.equal(calculations.parseDraftJson('{"kind":"other"}'), null);
    assert.equal(calculations.parseDraftJson('{"kind":"ups-picker-draft","mode":"basic"}').mode, 'basic');
    assert.equal(calculations.parseDraftJson('{"kind":"ups-picker-draft","groups":[null]}'), null);
    assert.equal(calculations.parseDraftJson('{"kind":"ups-picker-draft","devices":[{"name":"Server","load":"120","plugs":""}]}').devices[0].plugs, '');
});

test('invalid group forecast marks the site breakdown invalid', () => {
    const result = calculations.calculateGroupedLoadBreakdown(devices, [
        { id: 'g1', name: 'ห้องเซิร์ฟเวอร์', forecastValue: -5, forecastUnit: 'W' },
        { id: 'g2', name: 'กล้องวงจรปิด' },
        { id: 'g3', name: 'เครือข่าย' },
    ], 0, '%');
    assert.equal(result.groups[0].valid, false);
    assert.equal(result.site.valid, false);
});

test('paste parser keeps quoted commas and reads unquoted comma columns in order', () => {
    const quoted = calculations.parsePastedDevices('"UPS room 1,200",1,120', { existingCount: 0, mode: 'enterprise' });
    assert.equal(quoted.accepted.length, 1);
    assert.equal(quoted.accepted[0].name, 'UPS room 1,200');
    assert.equal(quoted.accepted[0].load, 120);

    const twoColumn = calculations.parsePastedDevices('Switch 24,60', { existingCount: 0 });
    assert.equal(twoColumn.accepted.length, 1);
    assert.equal(twoColumn.accepted[0].name, 'Switch 24');
    assert.equal(twoColumn.accepted[0].load, 60);
    const decimalLoad = calculations.parsePastedDevices('Rack 2,20.5', { existingCount: 0 });
    assert.equal(decimalLoad.accepted[0].name, 'Rack 2');
    assert.equal(decimalLoad.accepted[0].load, 20.5);

    const units = calculations.parsePastedDevices('Switch\t1\t100\tva', { existingCount: 0, mode: 'enterprise' });
    assert.equal(units.accepted[0].unit, 'VA');

    const basicVa = calculations.parsePastedDevices('Switch\t1\t100\tVA', { existingCount: 0, mode: 'basic' });
    assert.equal(basicVa.accepted.length, 0);
    assert.match(basicVa.rejected[0].message, /พื้นฐาน/);
});
