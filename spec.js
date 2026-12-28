(function (root, factory) {
    const calculations = (typeof module === 'object' && module.exports)
        ? require('./calculations.js')
        : root.UPScalculations;
    const api = factory(calculations);
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.UPSSpec = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function (UPScalculations) {
    'use strict';

    const POWER_FACTOR = 0.8;
    const EMPTY_MESSAGE = 'ยังไม่มีโหลด กรุณากรอกกำลังไฟของอุปกรณ์ก่อนดูสเปก UPS';
    const INVALID_MESSAGE = 'โหลดไม่ถูกต้อง กรุณาแก้รายการอุปกรณ์ก่อนดูสเปก UPS';
    const SCREENING_UNAVAILABLE = 'คำนวณ VA คัดกรองไม่ได้จากโหลดนี้';

    function finiteNumber(value) {
        if (typeof value === 'number') return Number.isFinite(value) ? value : null;
        if (typeof value === 'string' && value.trim() !== '') {
            const number = Number(value);
            return Number.isFinite(number) ? number : null;
        }
        return null;
    }

    function formatNumber(value) {
        if (!Number.isFinite(value)) return null;
        return String(Number(value.toFixed(6)));
    }

    function textValue(value) {
        return typeof value === 'string' ? value.trim() : '';
    }

    function runtimeFieldDiffers(runtimeValue, sizingValue) {
        return runtimeValue !== null && runtimeValue !== sizingValue;
    }

    function formulaRuntimeNote(runtimeBatteryAh, runtimeVoltage, runtimeEfficiency) {
        const parts = [];
        if (runtimeBatteryAh !== null) parts.push(formatNumber(runtimeBatteryAh) + ' Ah');
        if (runtimeVoltage !== null) parts.push(formatNumber(runtimeVoltage) + ' V');
        if (runtimeEfficiency !== null) parts.push('ประสิทธิภาพ ' + formatNumber(runtimeEfficiency) + '%');
        return parts.join(', ');
    }

    function manufacturerRuntimeNote(model, batteryConfig) {
        return [model, batteryConfig].filter(Boolean).join(' · ');
    }

    function blankSpec(status, message) {
        return {
            status,
            message,
            requiredWatts: null,
            loadVa: null,
            screeningVa: null,
            requiredOutlets: null,
            requiredRuntimeMinutes: null,
            estimatedRuntimeMinutes: null,
            batteryAh: null,
            voltage: null,
            efficiency: null,
            upsCount: 0,
            outletsPerUps: 0,
            rows: [],
            copyText: message,
        };
    }

    function row(key, label, value, estimate) {
        return { key, label, value, estimate: Boolean(estimate) };
    }

    function displayValue(text, estimate) {
        return estimate ? text + ' (ค่าประมาณ)' : text;
    }

    function formatUpsSearchSpec(spec) {
        if (!spec || spec.status !== 'ready') return spec && spec.message ? spec.message : EMPTY_MESSAGE;
        const lines = ['สเปก UPS สำหรับค้นหาในรายการสินค้าของคุณเอง'];
        if (spec.groupName) lines.push('กลุ่ม: ' + spec.groupName);
        lines.push('');
        for (const item of spec.rows) {
            lines.push('- ' + item.label + ': ' + displayValue(item.value, item.estimate));
        }
        lines.push('');
        lines.push('ค้นหารุ่นที่กำลัง W และ VA ไม่ต่ำกว่าค่าด้านบน มีเต้ารับพอ และสำรองไฟได้อย่างน้อยตามเวลาที่ต้องการ');
        lines.push('ตรวจพิกัด W/VA จำนวนเต้ารับ และกราฟ Runtime ของรุ่นจริงก่อนเลือก');
        return lines.join('\n');
    }

    function outletPlanText(requiredOutlets, upsCount, outletsPerUps) {
        if (requiredOutlets <= 0) return '0 รู';
        if (outletsPerUps > 0) {
            return requiredOutlets + ' รู · UPS ' + upsCount + ' เครื่องที่มีอย่างน้อย ' + outletsPerUps + ' รู';
        }
        return requiredOutlets + ' รู · UPS ประมาณ ' + upsCount + ' เครื่อง เพราะเกิน 12 รูต่อเครื่อง';
    }

    function buildUpsSearchSpec(input) {
        const source = input && typeof input === 'object' ? input : {};
        if (source.loadValid === false) return blankSpec('invalid', INVALID_MESSAGE);

        const totalLoadW = finiteNumber(source.totalLoadW);
        if (totalLoadW === null || totalLoadW <= 0) return blankSpec('empty', EMPTY_MESSAGE);

        const totalPlugs = finiteNumber(source.totalPlugs);
        const requiredOutlets = totalPlugs !== null && Number.isSafeInteger(totalPlugs) && totalPlugs >= 0
            ? totalPlugs : 0;
        const backupTimeMin = finiteNumber(source.backupTimeMin);
        const requiredRuntimeMinutes = backupTimeMin !== null && backupTimeMin > 0 ? backupTimeMin : null;
        const batteryAh = finiteNumber(source.batteryAh);
        const voltage = finiteNumber(source.voltage);
        const efficiency = finiteNumber(source.efficiency);
        const runtimeMinutes = finiteNumber(source.runtimeMinutes);
        const runtimeBatteryAh = finiteNumber(source.runtimeBatteryAh);
        const runtimeVoltage = finiteNumber(source.runtimeVoltage);
        const runtimeEfficiency = finiteNumber(source.runtimeEfficiency);
        const runtimeCurveModel = textValue(source.runtimeCurveModel);
        const runtimeCurveBatteryConfig = textValue(source.runtimeCurveBatteryConfig);
        const manufacturerCurve = source.runtimeSource === 'manufacturer';
        const formulaInputsDiffer = !manufacturerCurve && (
            runtimeFieldDiffers(runtimeBatteryAh, batteryAh)
            || runtimeFieldDiffers(runtimeVoltage, voltage)
            || runtimeFieldDiffers(runtimeEfficiency, efficiency)
        );
        const attributeRuntime = manufacturerCurve || formulaInputsDiffer;
        const forecastWatt = finiteNumber(source.forecastWatt);
        const screeningVa = UPScalculations.recommendUpsVA(totalLoadW);
        const loadVa = totalLoadW / POWER_FACTOR;
        const outletPlan = UPScalculations.planOutlets(requiredOutlets);
        const upsCount = outletPlan.requiredUpsCount;
        const outletsPerUps = outletPlan.outletsPerUps;
        let runtimeValue = runtimeMinutes === null ? 'ยังคำนวณไม่ได้' : formatNumber(runtimeMinutes) + ' นาที';
        if (runtimeMinutes !== null && manufacturerCurve) {
            const curveNote = manufacturerRuntimeNote(runtimeCurveModel, runtimeCurveBatteryConfig);
            runtimeValue += ' จากกราฟ ' + (curveNote || 'ที่นำเข้า');
        } else if (runtimeMinutes !== null && formulaInputsDiffer) {
            const runtimeNote = formulaRuntimeNote(
                runtimeBatteryAh !== null ? runtimeBatteryAh : batteryAh,
                runtimeVoltage !== null ? runtimeVoltage : voltage,
                runtimeEfficiency !== null ? runtimeEfficiency : efficiency,
            );
            if (runtimeNote) runtimeValue += ' จากแบตเตอรี่ ' + runtimeNote;
        }

        const rows = [
            row('requiredWatts', 'กำลังที่ต้องการ', formatNumber(totalLoadW) + ' W', false),
            row('loadVa', 'VA ของโหลดที่ PF 0.8', formatNumber(loadVa) + ' VA', true),
            row(
                'screeningVa',
                'VA คัดกรองขั้นต่ำ',
                Number.isFinite(screeningVa) ? formatNumber(screeningVa) + ' VA ขึ้นไป' : SCREENING_UNAVAILABLE,
                Number.isFinite(screeningVa),
            ),
            row('requiredOutlets', 'จำนวนเต้ารับ', outletPlanText(requiredOutlets, upsCount, outletsPerUps), false),
            row(
                'requiredRuntimeMinutes',
                'เวลาสำรองที่ต้องการ',
                requiredRuntimeMinutes === null ? 'ยังไม่ได้ระบุ' : formatNumber(requiredRuntimeMinutes) + ' นาที',
                false,
            ),
            row(
                'estimatedRuntimeMinutes',
                'Runtime ที่คำนวณได้',
                runtimeValue,
                runtimeMinutes !== null,
            ),
            row(
                'batteryAh',
                attributeRuntime ? 'ความจุแบตเตอรี่ที่ต้องการ' : 'ความจุแบตเตอรี่',
                batteryAh === null ? 'ยังคำนวณไม่ได้' : formatNumber(batteryAh) + ' Ah',
                batteryAh !== null,
            ),
            row(
                'voltage',
                manufacturerCurve ? 'แรงดันที่ใช้คำนวณความจุที่ต้องการ' : 'แรงดันแบตเตอรี่',
                voltage === null ? 'ยังไม่ได้ระบุ' : formatNumber(voltage) + ' V',
                false,
            ),
            row(
                'efficiency',
                manufacturerCurve ? 'สมมติฐานประสิทธิภาพสำหรับความจุที่ต้องการ' : 'สมมติฐานประสิทธิภาพ UPS',
                efficiency === null ? 'ยังไม่ได้ระบุ' : formatNumber(efficiency) + '%',
                false,
            ),
        ];
        if (forecastWatt !== null && forecastWatt > 0) {
            rows.push(row('forecastWatt', 'Forecast ที่รวมในโหลดแล้ว', formatNumber(forecastWatt) + ' W', false));
        }

        const spec = {
            status: 'ready',
            message: '',
            groupName: textValue(source.groupName),
            requiredWatts: totalLoadW,
            loadVa,
            screeningVa: Number.isFinite(screeningVa) ? screeningVa : null,
            requiredOutlets,
            requiredRuntimeMinutes,
            estimatedRuntimeMinutes: runtimeMinutes,
            batteryAh,
            voltage,
            efficiency,
            upsCount,
            outletsPerUps,
            rows,
            copyText: '',
        };
        spec.copyText = formatUpsSearchSpec(spec);
        return spec;
    }

    function buildGroupedUpsSearchSpecs(input) {
        const source = input && typeof input === 'object' ? input : {};
        const groups = Array.isArray(source.groups) ? source.groups : [];
        if (!groups.length) {
            return [{ groupId: null, groupName: '', spec: buildUpsSearchSpec(source) }];
        }
        const grouped = UPScalculations.calculateGroupedLoadBreakdown(
            source.devices,
            groups,
            source.forecastValue,
            source.forecastUnit,
        );
        return groups.map(group => {
            const breakdown = grouped.groups.find(item => item.id === group.id) || {
                valid: false, totalLoad: 0, totalPlugs: 0, forecastWatt: 0, deviceLoad: 0,
            };
            const groupOwnsRuntime = group && (
                Object.prototype.hasOwnProperty.call(group, 'runtimeBatteryAh')
                || Object.prototype.hasOwnProperty.call(group, 'runtimeSource')
                || Object.prototype.hasOwnProperty.call(group, 'runtimeCurve')
            );
            const groupCurve = groupOwnsRuntime ? (group.runtimeCurve || null) : null;
            const runtimeSource = groupOwnsRuntime
                ? (group.runtimeSource === 'manufacturer' ? 'manufacturer' : 'formula')
                : source.runtimeSource;
            const runtimeCurvePoints = groupOwnsRuntime
                ? (groupCurve && Array.isArray(groupCurve.points) ? groupCurve.points : null)
                : source.runtimeCurvePoints;
            const runtimeBatteryAh = groupOwnsRuntime
                ? (group.runtimeBatteryAh === undefined ? null : group.runtimeBatteryAh)
                : source.runtimeBatteryAh;
            const runtimeBatteryWasAutoFilled = groupOwnsRuntime
                ? runtimeBatteryAh === null || runtimeBatteryAh === undefined || runtimeBatteryAh === ''
                : source.runtimeBatteryWasAutoFilled;
            const runtimeCurveModel = groupOwnsRuntime
                ? (groupCurve ? groupCurve.model : '')
                : source.runtimeCurveModel;
            const runtimeCurveBatteryConfig = groupOwnsRuntime
                ? (groupCurve ? groupCurve.batteryConfig : '')
                : source.runtimeCurveBatteryConfig;
            const backupTimeMin = finiteNumber(group.backupTime) ?? source.backupTimeMin;
            const voltage = source.mode === 'basic' ? 12 : (finiteNumber(group.voltage) ?? source.voltage);
            const runtimeVoltage = source.mode === 'basic' ? 12 : (finiteNumber(group.voltage) ?? source.runtimeVoltage);
            const sizing = UPScalculations.calculateGroupUpsSizing(breakdown, {
                loadValid: source.loadValid !== false && grouped.site.valid,
                backupTime: backupTimeMin,
                voltage,
                efficiency: source.efficiency,
                runtimeVoltage,
                runtimeEfficiency: source.runtimeEfficiency,
                runtimeSource,
                runtimeCurvePoints,
                runtimeBatteryAh,
                runtimeBatteryWasAutoFilled,
            });
            const spec = buildUpsSearchSpec({
                loadValid: sizing.loadValid,
                totalLoadW: sizing.totalLoad,
                totalPlugs: sizing.totalPlugs,
                backupTimeMin,
                batteryAh: sizing.batteryAh,
                voltage,
                efficiency: source.efficiency,
                runtimeMinutes: sizing.runtimeMinutes,
                runtimeSource,
                forecastWatt: sizing.forecastWatt,
                runtimeBatteryAh: sizing.runtimeBatteryAh,
                runtimeVoltage,
                runtimeEfficiency: source.runtimeEfficiency,
                runtimeCurveModel,
                runtimeCurveBatteryConfig,
                groupName: group.name,
            });
            return { groupId: group.id, groupName: group.name, spec };
        });
    }

    return { buildUpsSearchSpec, buildGroupedUpsSearchSpecs };
}));
