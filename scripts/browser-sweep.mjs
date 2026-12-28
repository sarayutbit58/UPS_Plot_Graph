import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const calculations = require('../calculations.js');
const BASE = process.env.SWEEP_URL || 'http://127.0.0.1:8765/index.html';
const VALUES = ['', '0', '-1', '1.5', '1e20'];
const failures = [];

function fail(message) {
    failures.push(message);
    console.log('FAIL', message);
}

async function reset(page) {
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });
}

async function waitAutosave(page) {
    await page.waitForTimeout(400);
}

async function setField(page, selector, value) {
    const field = page.locator(selector).first();
    await field.waitFor({ state: 'attached' });
    const tag = await field.evaluate(el => el.tagName);
    if (tag === 'SELECT') {
        const options = await field.locator('option').evaluateAll(nodes => nodes.map(node => node.value));
        if (!options.includes(value)) return false;
        await field.selectOption(value);
        return true;
    }
    await field.evaluate((el, next) => {
        el.value = next;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    }, value);
    return true;
}

async function readField(page, selector) {
    return page.locator(selector).first().evaluate(el => el.value);
}

async function prepareSite(page, { mode, view, groups }) {
    if (mode === 'enterprise') await page.click('#enterpriseModeButton');
    await page.fill('.device-name', 'seed');
    await page.fill('.device-load', '100');
    if (groups) {
        await page.fill('#newDeviceGroupName', 'A');
        await page.click('#addDeviceGroupBtn');
        await page.fill('#newDeviceGroupName', 'B');
        await page.click('#addDeviceGroupBtn');
    }
    if (view === 'table') await page.click('#deviceViewTableBtn');
}

function fieldsFor(mode, view, grouped) {
    const devicePrefix = view === 'table' ? '#deviceTableView ' : '';
    const fields = [
        { name: 'siteName', selector: '#siteName', step: 1 },
        { name: 'deviceName', selector: view === 'table' ? '#deviceTableView [data-field="name"]' : '.device-name', step: 1 },
        { name: 'quantity', selector: view === 'table' ? '#deviceTableView [data-field="quantity"]' : '.device-quantity', step: 1 },
        { name: 'load', selector: view === 'table' ? '#deviceTableView [data-field="load"]' : '.device-load', step: 1 },
        { name: 'paste', selector: '#pasteDevicesInput', step: 1 },
        { name: 'newGroupName', selector: '#newDeviceGroupName', step: 1 },
        { name: 'backupTime', selector: '#backupTimeMin', step: 2 },
    ];
    if (mode === 'enterprise') {
        fields.push(
            { name: 'plugs', selector: view === 'table' ? '#deviceTableView [data-field="plugs"]' : '.device-plugs', step: 1 },
            { name: 'forecast', selector: '#forecastValue', step: 1 },
            { name: 'efficiency', selector: '#upsEfficiency', step: 2 },
            { name: 'runtimeAh', selector: '#runtimeBatteryAh', step: 3 },
            { name: 'curveModel', selector: '#runtimeCurveModel', step: 3 },
            { name: 'curveBattery', selector: '#runtimeCurveBatteryConfig', step: 3 },
            { name: 'curveSource', selector: '#runtimeCurveSource', step: 3 },
            { name: 'curveConditions', selector: '#runtimeCurveConditions', step: 3 },
        );
        if (view === 'cards') {
            fields.push({ name: 'plugGroup', selector: '.device-plug-group', step: 1, openDetails: true });
        }
    } else {
        fields.push(
            { name: 'plugs', selector: '.device-plugs', step: 1 },
            { name: 'runtimeAh', selector: '#runtimeBatteryAh', step: 3 },
        );
        if (view === 'cards') {
            fields.push({ name: 'plugGroup', selector: '.device-plug-group', step: 1, openDetails: true });
        }
    }
    if (grouped) {
        fields.push(
            { name: 'groupName', selector: '.device-group-name', step: 1 },
            { name: 'groupBackup', selector: '[id^="group-backup-"]', step: 1 },
        );
        if (mode === 'enterprise') {
            fields.push({ name: 'groupForecast', selector: '[id^="group-forecast-"]:not([id*="unit"])', step: 1 });
        }
        fields.push({ name: 'groupRuntimeAh', selector: '[id^="group-runtime-ah-"]', step: 3 });
    }
    return fields.map(field => ({ ...field, devicePrefix }));
}

async function sweepDrafts(page) {
    let checked = 0;
    for (const mode of ['basic', 'enterprise']) {
        for (const view of ['cards', 'table']) {
            for (const grouped of [false, true]) {
                for (const field of fieldsFor(mode, view, grouped)) {
                    for (const value of VALUES) {
                        await reset(page);
                        await prepareSite(page, { mode, view, groups: grouped });
                        if (field.step > 1) {
                            await page.click(`#step${field.step}-indicator`);
                            if (await page.evaluate(() => currentStep) !== field.step) {
                                fail(`${mode}/${view}/grouped=${grouped} could not open step ${field.step} for ${field.name}`);
                                continue;
                            }
                        }
                        if (field.openDetails) {
                            await page.locator('details').first().evaluate(el => { el.open = true; });
                        }
                        const applied = await setField(page, field.selector, value);
                        if (!applied) continue;
                        if ((field.name === 'runtimeAh' || field.name === 'groupRuntimeAh') && value === '') {
                            await page.evaluate(step => showStep(step), field.step);
                        }
                        await page.waitForTimeout(50);
                        const entered = await readField(page, field.selector);
                        await waitAutosave(page);
                        await page.reload({ waitUntil: 'networkidle' });
                        const restoredMode = await page.evaluate(() => currentMode);
                        const restoredName = await page.locator(view === 'table' ? '#deviceTableView [data-field="name"], .device-name' : '.device-name').first().inputValue().catch(() => '');
                        if (restoredMode !== mode) {
                            fail(`${mode}/${view}/grouped=${grouped} ${field.name}=${JSON.stringify(value)} reset mode to ${restoredMode}`);
                            continue;
                        }
                        if (field.name !== 'deviceName' && restoredName !== 'seed' && view === 'cards') {
                            const cardName = await page.locator('.device-name').first().inputValue().catch(() => '');
                            if (cardName !== 'seed') {
                                fail(`${mode}/${view}/grouped=${grouped} ${field.name}=${JSON.stringify(value)} lost device name, got ${JSON.stringify(cardName)}`);
                                continue;
                            }
                        }
                        if (field.step > 1 && await page.evaluate(() => currentStep) !== field.step) {
                            await page.click(`#step${field.step}-indicator`).catch(() => {});
                        }
                        if (field.openDetails) {
                            await page.locator('details').first().evaluate(el => { el.open = true; }).catch(() => {});
                        }
                        const restored = await readField(page, field.selector).catch(() => null);
                        if (restored !== entered) {
                            fail(`${mode}/${view}/grouped=${grouped} ${field.name}=${JSON.stringify(value)} entered ${JSON.stringify(entered)} restored ${JSON.stringify(restored)}`);
                        }
                        checked += 1;
                        if (checked % 40 === 0) console.log('draft cases', checked);
                    }
                }
            }
        }
    }
    console.log('draft cases', checked);
}

async function groupedReady(page) {
    await reset(page);
    await page.fill('.device-name', 'one');
    await page.fill('.device-load', '100');
    await page.fill('#newDeviceGroupName', 'A');
    await page.click('#addDeviceGroupBtn');
    await page.fill('#newDeviceGroupName', 'B');
    await page.click('#addDeviceGroupBtn');
    await page.click('button:has-text("เพิ่มอุปกรณ์ในกลุ่ม B")');
    await page.locator('.device-card').nth(1).locator('.device-name').fill('two');
    await page.locator('.device-card').nth(1).locator('.device-load').fill('40');
    await page.click('button:has-text("เพิ่มอุปกรณ์ในกลุ่ม A")');
    await page.locator('.device-card').nth(2).locator('.device-name').fill('three');
    await page.locator('.device-card').nth(2).locator('.device-load').fill('20');
}

async function visitAllSteps(page) {
    for (const step of [2, 3, 4, 1]) {
        await page.click(`#step${step}-indicator`);
    }
}

async function undoEnabled(page) {
    return !(await page.locator('#undoButton').isDisabled());
}

async function expectUndoWorks(page, label, before) {
    if (!(await undoEnabled(page))) {
        fail(`${label}: Undo disabled`);
        return;
    }
    await page.click('#undoButton');
    await page.waitForTimeout(150);
    const after = await before.read();
    if (!before.ok(after)) fail(`${label}: Undo did not restore (${JSON.stringify(after)})`);
}

async function sweepUndo(page) {
    const actions = [
        {
            name: 'delete device',
            async run() {
                await groupedReady(page);
                await page.locator('.device-card').nth(2).locator('button:has-text("ลบ")').click();
                return {
                    read: async () => page.locator('.device-card').count(),
                    ok: count => count === 3,
                };
            },
        },
        {
            name: 'add group',
            async run() {
                await groupedReady(page);
                await page.fill('#newDeviceGroupName', 'C');
                await page.click('#addDeviceGroupBtn');
                return {
                    read: async () => page.locator('.device-group-name').count(),
                    ok: count => count === 2,
                };
            },
        },
        {
            name: 'delete group',
            async run() {
                await groupedReady(page);
                await page.locator('button[aria-label="ลบกลุ่ม B"]').click();
                return {
                    read: async () => page.locator('.device-group-name').count(),
                    ok: count => count === 2,
                };
            },
        },
        {
            name: 'bulk move',
            async run() {
                await groupedReady(page);
                const firstGroup = await page.locator('.device-card').nth(0).locator('.device-group').inputValue();
                await page.locator('.device-card').nth(0).locator('.device-select').check();
                await page.selectOption('#bulkMoveGroupSelect', await page.locator('.device-group-name').nth(1).evaluate(el => el.id.replace('device-group-name-', '')));
                await page.click('button:has-text("ย้ายรายการที่เลือก")');
                return {
                    read: async () => page.locator('.device-card').nth(0).locator('.device-group').inputValue(),
                    ok: value => value === firstGroup,
                };
            },
        },
        {
            name: 'restart',
            async run() {
                await groupedReady(page);
                await page.click('#step4-indicator');
                await page.click('#restartBtn');
                return {
                    read: async () => page.locator('.device-name').first().inputValue(),
                    ok: name => name === 'one',
                };
            },
        },
        {
            name: 'import',
            async run() {
                await groupedReady(page);
                const exported = calculations.buildExportData({
                    mode: 'basic',
                    siteName: 'imported-site',
                    devices: [{ name: 'Imported', load: 80, unit: 'W', quantity: 1, plugs: 1 }],
                    calculatedData: { forecastValue: 0, forecastUnit: '%', totalLoad: 80 },
                    settings: { backupTime: 60, voltage: 12, efficiency: 85, runtimeBatteryAh: null },
                });
                const file = path.join(os.tmpdir(), 'ups-sweep-import.json');
                fs.writeFileSync(file, JSON.stringify(exported));
                page.once('dialog', dialog => dialog.accept());
                await page.setInputFiles('#importJsonFileToolbar', file);
                await page.waitForTimeout(300);
                return {
                    read: async () => page.locator('#siteName').inputValue(),
                    ok: name => name !== 'imported-site',
                };
            },
        },
    ];

    for (const action of actions) {
        const immediate = await action.run();
        await expectUndoWorks(page, `${action.name} immediate`, immediate);

        const navigated = await action.run();
        await visitAllSteps(page);
        await expectUndoWorks(page, `${action.name} after steps`, navigated);

        const viewed = await action.run();
        await page.click('#step1-indicator');
        await page.click('#deviceViewTableBtn');
        await page.click('#deviceViewCardsBtn');
        await expectUndoWorks(page, `${action.name} after view switch`, viewed);
    }

    const edits = [
        {
            name: 'add device',
            async run() { await page.locator('button:has-text("เพิ่มอุปกรณ์ในกลุ่ม A")').click(); },
        },
        {
            name: 'duplicate',
            async run() { await page.locator('.device-card').nth(0).locator('button:has-text("สำเนา")').click(); },
        },
        {
            name: 'paste',
            async run() {
                await page.fill('#pasteDevicesInput', 'Router\t1\t50');
                await page.click('button:has-text("เพิ่มจากแถวที่วาง")');
            },
        },
        {
            name: 'switch mode',
            async run() { await page.click('#enterpriseModeButton'); },
        },
        {
            name: 'type name',
            async run() { await page.fill('.device-name', 'edited'); },
        },
        {
            name: 'manual runtime Ah',
            async run() {
                await page.click('#step3-indicator');
                await setField(page, '#runtimeBatteryAh', '20');
            },
        },
    ];

    for (const edit of edits) {
        await groupedReady(page);
        await page.locator('.device-card').nth(2).locator('button:has-text("ลบ")').click();
        if (!(await undoEnabled(page))) fail(`${edit.name}: Undo missing before edit`);
        await edit.run();
        await page.waitForTimeout(100);
        if (await undoEnabled(page)) fail(`${edit.name}: Undo stayed enabled after edit`);
        const countBefore = await page.locator('.device-card').count();
        if (!(await page.locator('#undoButton').isDisabled())) {
            await page.click('#undoButton');
        }
        const countAfter = await page.locator('.device-card').count();
        if (countAfter !== countBefore && edit.name !== 'manual runtime Ah') {
            fail(`${edit.name}: disabled Undo still changed the page`);
        }
    }

    await groupedReady(page);
    await page.locator('.device-card').nth(2).locator('button:has-text("ลบ")').click();
    await visitAllSteps(page);
    if (!(await undoEnabled(page))) fail('step navigation disabled Undo');
    await page.click('#step3-indicator');
    const autoAh = await page.inputValue('#runtimeBatteryAh').catch(() => '');
    await page.click('#step1-indicator');
    if (!(await undoEnabled(page))) fail('auto-filled runtime Ah disabled Undo');
    if (autoAh === '') {
        await page.click('#step3-indicator');
    }
}

async function sweepPasteAndAh(page) {
    await reset(page);
    await page.fill('#pasteDevicesInput', 'Switch 24,60\nRack 2,20.5');
    await page.click('button:has-text("เพิ่มจากแถวที่วาง")');
    const names = await page.locator('.device-name').evaluateAll(nodes => nodes.map(node => node.value));
    const loads = await page.locator('.device-load').evaluateAll(nodes => nodes.map(node => node.value));
    if (!names.includes('Switch 24') || !loads.includes('60')) fail(`paste Switch 24,60 -> ${names} ${loads}`);
    if (!names.includes('Rack 2') || !loads.includes('20.5')) fail(`paste Rack 2,20.5 -> ${names} ${loads}`);

    await reset(page);
    await page.fill('.device-load', '120');
    await page.click('#step3-indicator');
    const before = await page.inputValue('#runtimeBatteryAh');
    await waitAutosave(page);
    await page.reload({ waitUntil: 'networkidle' });
    const afterStep = await page.evaluate(() => currentStep);
    const afterAh = await page.inputValue('#runtimeBatteryAh');
    if (afterStep !== 3 || afterAh !== before || afterAh === '') {
        fail(`step 3 reload Ah before ${JSON.stringify(before)} after ${JSON.stringify(afterAh)} step ${afterStep}`);
    }
}

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage();
page.on('pageerror', error => fail(`pageerror ${error.message}`));
try {
    await sweepDrafts(page);
    await sweepUndo(page);
    await sweepPasteAndAh(page);
} finally {
    await browser.close();
}

if (failures.length) {
    console.log(`SWEEP FAILED ${failures.length}`);
    process.exit(1);
}
console.log('SWEEP CLEAN');
