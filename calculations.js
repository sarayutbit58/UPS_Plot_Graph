(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    root.UPScalculations = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const DEFAULT_POWER_FACTOR = 0.8;
    const MAX_DEVICES = 500;
    const MAX_DEVICE_NAME_LENGTH = 160;
    const MAX_IMPORT_FILE_BYTES = 1_000_000;
    const MAX_PLUG_GROUPS = 100;
    const MAX_GROUPS = 20;
    const MAX_GROUP_NAME_LENGTH = 80;
    const MAX_GROUP_ID_LENGTH = 40;
    const MAX_SITE_NAME_LENGTH = 120;
    const DRAFT_STORAGE_KEY = 'ups-picker-draft-v1';

    function utf8ByteLength(text) {
        let bytes = 0;
        for (let index = 0; index < text.length; index++) {
            const code = text.charCodeAt(index);
            if (code <= 0x7f) bytes++;
            else if (code <= 0x7ff) bytes += 2;
            else if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length
                && text.charCodeAt(index + 1) >= 0xdc00 && text.charCodeAt(index + 1) <= 0xdfff) {
                bytes += 4;
                index++;
            } else bytes += 3;
        }
        return bytes;
    }

    function parseImportJson(jsonText) {
        if (typeof jsonText !== 'string' || utf8ByteLength(jsonText) > MAX_IMPORT_FILE_BYTES) {
            throw invalidImport('ไฟล์ JSON ไม่ถูกต้องหรือมีขนาดใหญ่เกินไป');
        }
        const source = jsonText.charCodeAt(0) === 0xfeff ? jsonText.slice(1) : jsonText;
        JSON.parse(source);
        let preserved = '';
        let inString = false;
        let escaped = false;
        const numberToken = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
        for (let index = 0; index < source.length; index++) {
            const character = source[index];
            if (inString) {
                preserved += character;
                if (escaped) escaped = false;
                else if (character === '\\') escaped = true;
                else if (character === '"') inString = false;
                continue;
            }
            if (character === '"') {
                inString = true;
                preserved += character;
                continue;
            }
            if (character === '-' || (character >= '0' && character <= '9')) {
                numberToken.lastIndex = index;
                const match = numberToken.exec(source);
                if (match) {
                    preserved += JSON.stringify(match[0]);
                    index += match[0].length - 1;
                    continue;
                }
            }
            preserved += character;
        }
        return JSON.parse(preserved);
    }

    function finiteNumber(value) {
        if (value === null || value === undefined || typeof value === 'boolean') return null;
        if (typeof value !== 'number' && typeof value !== 'string') return null;
        if (typeof value === 'string' && value.trim() === '') return null;
        const number = Number(value);
        return Number.isFinite(number) ? number : null;
    }

    function decimalFraction(value) {
        if (typeof value !== 'number' && typeof value !== 'string') return null;
        const text = typeof value === 'string' ? value.trim() : Number.isFinite(value) ? value.toString() : '';
        if (text.length === 0 || text.length > 512) return null;
        const match = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/i.exec(text);
        if (!match) return null;
        const fraction = match[4] ?? match[3] ?? '';
        const whole = match[2] || '0';
        const exponent = Number(match[5] || 0);
        if (!Number.isSafeInteger(exponent)) return null;
        let numerator = BigInt(`${whole}${fraction}`);
        let denominator = 1n;
        const scale = fraction.length - exponent;
        if (Math.abs(scale) > 1024) return null;
        if (scale > 0) denominator = 10n ** BigInt(scale);
        else if (scale < 0) numerator *= 10n ** BigInt(-scale);
        if (match[1] === '-') numerator = -numerator;
        return { numerator, denominator };
    }

    function decimalInputMatchesNumber(value, number) {
        const inputFraction = decimalFraction(value);
        const numberFraction = decimalFraction(number);
        return Boolean(inputFraction && numberFraction
            && inputFraction.numerator * numberFraction.denominator === numberFraction.numerator * inputFraction.denominator);
    }

    function canonicalNumericOrRaw(value) {
        const number = finiteNumber(value);
        return number !== null && decimalInputMatchesNumber(value, number) ? number : value;
    }

    function scaledIntegerText(value, places) {
        const negative = value < 0n;
        const digits = (negative ? -value : value).toString().padStart(places + 1, '0');
        const whole = places ? digits.slice(0, -places) : digits;
        const fraction = places ? `.${digits.slice(-places)}` : '';
        return `${negative ? '-' : ''}${whole}${fraction}`;
    }

    function roundFractionToScaledInteger(numerator, denominator, places) {
        if (denominator <= 0n) return null;
        const scaledNumerator = numerator * (10n ** BigInt(places));
        const negative = scaledNumerator < 0n;
        const magnitude = negative ? -scaledNumerator : scaledNumerator;
        const rounded = (magnitude * 2n + denominator) / (denominator * 2n);
        return negative ? -rounded : rounded;
    }

    function fromScaledInteger(value, places) {
        const text = scaledIntegerText(value, places);
        const number = Number(text);
        if (!Number.isFinite(number) || Math.abs(number) >= 1e21 || number.toFixed(places) !== text) return null;
        return number;
    }

    function normalizePlugGroups(groups, totalPlugs) {
        const total = finiteNumber(totalPlugs);
        if (total === null || !decimalInputMatchesNumber(totalPlugs, total)
            || !Number.isSafeInteger(total) || total < 1) {
            throw new Error('ตรวจสอบจำนวนปลั๊กต่อเครื่อง');
        }
        if (groups === undefined) return [{ connector: null, count: total }];
        if (!Array.isArray(groups) || !groups.length || groups.length > MAX_PLUG_GROUPS) {
            throw new Error('ตรวจสอบกลุ่มชนิดหัวต่อและจำนวนปลั๊ก');
        }
        let countSum = 0;
        const normalized = groups.map(group => {
            if (!group || typeof group !== 'object' || Array.isArray(group)
                || ![null, 'IEC_C14', 'IEC_C20', 'NEMA_5_15P'].includes(group.connector)) {
                throw new Error('ชนิดหัวต่อปลั๊กไม่ถูกต้อง');
            }
            const count = finiteNumber(group.count);
            if (count === null || !decimalInputMatchesNumber(group.count, count)
                || !Number.isSafeInteger(count) || count < 1) {
                throw new Error('จำนวนปลั๊กในแต่ละกลุ่มต้องเป็นจำนวนเต็มบวก');
            }
            countSum += count;
            if (!Number.isSafeInteger(countSum)) throw new Error('จำนวนปลั๊กรวมมากเกินไป');
            return { connector: group.connector, count };
        });
        if (countSum !== total) throw new Error('จำนวนปลั๊กแต่ละชนิดรวมกันต้องเท่ากับจำนวนปลั๊กต่อเครื่อง');
        return normalized;
    }

    function calculateLoadBreakdown(inputDevices, forecastValue, forecastUnit) {
        if (!Array.isArray(inputDevices)) {
            return { devices: [], deviceLoad: 0, forecastWatt: 0, totalLoad: 0, totalPlugs: 0, precisionInvalidTarget: null, invalidPlugIndex: null, invalidQuantityIndex: null, valid: false };
        }
        const devices = [];
        let deviceLoad = 0;
        let deviceLoadMicroWatts = 0n;
        let totalPlugs = 0;
        let inputsValid = true;
        let precisionInvalidTarget = null;
        let invalidPlugIndex = null;
        let invalidQuantityIndex = null;
        inputDevices.forEach((device, index) => {
            const rawLoad = device && device.load;
            const load = finiteNumber(rawLoad);
            const loadFraction = decimalFraction(rawLoad);
            if (load === null) {
                if (rawLoad !== undefined && rawLoad !== null && !(typeof rawLoad === 'string' && rawLoad.trim() === '')) inputsValid = false;
                return;
            }
            if (!loadFraction || loadFraction.numerator < 0n) {
                inputsValid = false;
                return;
            }
            if (!decimalInputMatchesNumber(rawLoad, load)) {
                inputsValid = false;
                if (loadFraction.numerator > 0n) precisionInvalidTarget ??= { type: 'device-load', index };
                return;
            }
            const unit = device.unit === undefined || device.unit === null || device.unit === '' ? 'W' : device.unit;
            if (!['W', 'VA'].includes(unit)) {
                inputsValid = false;
                return;
            }
            const rawQuantity = device.quantity === undefined ? 1 : device.quantity;
            const quantity = finiteNumber(rawQuantity);
            if (quantity === null || !decimalInputMatchesNumber(rawQuantity, quantity)
                || !Number.isSafeInteger(quantity) || quantity < 1) {
                inputsValid = false;
                invalidQuantityIndex ??= index;
                return;
            }
            const wattsNumerator = unit === 'VA' ? loadFraction.numerator * 4n : loadFraction.numerator;
            const wattsDenominator = unit === 'VA' ? loadFraction.denominator * 5n : loadFraction.denominator;
            const rawPlugs = device.plugs === undefined || device.plugs === null ? 1 : device.plugs;
            const plugs = finiteNumber(rawPlugs);
            if (plugs === null || !decimalInputMatchesNumber(rawPlugs, plugs)
                || !Number.isSafeInteger(plugs) || plugs < 1) {
                inputsValid = false;
                invalidPlugIndex ??= index;
                return;
            }
            const rowOutletCount = quantity * plugs;
            if (!Number.isSafeInteger(rowOutletCount) || !Number.isSafeInteger(totalPlugs + rowOutletCount)) {
                inputsValid = false;
                invalidQuantityIndex ??= index;
                return;
            }
            const rowMicroWatts = roundFractionToScaledInteger(wattsNumerator, wattsDenominator, 6);
            const roundedWatts = rowMicroWatts === null ? null : fromScaledInteger(rowMicroWatts, 6);
            if (roundedWatts === null) {
                inputsValid = false;
                precisionInvalidTarget ??= { type: 'device-load', index };
                return;
            }
            if (loadFraction.numerator > 0n && roundedWatts === 0) {
                inputsValid = false;
                precisionInvalidTarget ??= { type: 'device-load', index };
                return;
            }
            const rowTotalMicroWatts = rowMicroWatts === null ? null : rowMicroWatts * BigInt(quantity);
            const nextDeviceLoadMicroWatts = rowTotalMicroWatts === null ? null : deviceLoadMicroWatts + rowTotalMicroWatts;
            const nextDeviceLoad = nextDeviceLoadMicroWatts === null ? null : fromScaledInteger(nextDeviceLoadMicroWatts, 6);
            if (nextDeviceLoad === null) {
                inputsValid = false;
                precisionInvalidTarget ??= { type: 'device-load', index };
                return;
            }
            const normalized = { name: String(device.name ?? ''), load, unit, quantity, watts: roundedWatts, plugs };
            if (typeof device.groupId === 'string' && device.groupId.trim()) {
                normalized.groupId = device.groupId.trim();
            }
            if (device.plugGroups !== undefined) {
                try {
                    normalized.plugGroups = normalizePlugGroups(device.plugGroups, plugs);
                } catch (_) {
                    inputsValid = false;
                    invalidPlugIndex ??= index;
                    return;
                }
            }
            devices.push(normalized);
            deviceLoadMicroWatts = nextDeviceLoadMicroWatts;
            deviceLoad = nextDeviceLoad;
            totalPlugs += rowOutletCount;
        });
        const rawForecast = finiteNumber(forecastValue);
        const forecastProvided = forecastValue !== undefined && forecastValue !== null && !(typeof forecastValue === 'string' && forecastValue.trim() === '');
        const parsedForecastFraction = forecastProvided ? decimalFraction(forecastValue) : decimalFraction(0);
        if ((forecastProvided && (rawForecast === null || !parsedForecastFraction || !decimalInputMatchesNumber(forecastValue, rawForecast)))
            || rawForecast < 0 || (parsedForecastFraction && parsedForecastFraction.numerator < 0n)) inputsValid = false;
        const forecastFraction = parsedForecastFraction || decimalFraction(0);
        const resolvedForecastUnit = forecastUnit === undefined || forecastUnit === null || forecastUnit === '' ? '%' : forecastUnit;
        if (!['%', 'W'].includes(resolvedForecastUnit)) inputsValid = false;
        const unit = resolvedForecastUnit === 'W' ? 'W' : '%';
        const forecastNumerator = unit === '%' ? deviceLoadMicroWatts * forecastFraction.numerator : forecastFraction.numerator;
        const forecastDenominator = unit === '%'
            ? 1_000_000n * forecastFraction.denominator * 100n
            : forecastFraction.denominator;
        const forecastMicroWatts = roundFractionToScaledInteger(forecastNumerator, forecastDenominator, 6);
        const roundedForecastWatt = forecastMicroWatts === null ? null : fromScaledInteger(forecastMicroWatts, 6);
        const forecastPositive = forecastFraction.numerator > 0n && (unit === 'W' || deviceLoad > 0);
        if (roundedForecastWatt === null) {
            inputsValid = false;
            if (forecastPositive) precisionInvalidTarget ??= { type: 'forecast' };
        }
        if (forecastPositive && roundedForecastWatt === 0) {
            inputsValid = false;
            precisionInvalidTarget ??= { type: 'forecast' };
        }
        const roundedTotalLoad = forecastMicroWatts === null
            ? null : fromScaledInteger(deviceLoadMicroWatts + forecastMicroWatts, 6);
        if (roundedTotalLoad === null) {
            inputsValid = false;
            precisionInvalidTarget ??= { type: 'forecast' };
        }
        const roundedDeviceLoad = deviceLoad;
        const positiveComponentRoundedAway = (deviceLoad > 0 && roundedDeviceLoad === 0)
            || (forecastPositive && roundedForecastWatt === 0);
        const valid = inputsValid && !positiveComponentRoundedAway
            && roundedDeviceLoad !== null && roundedForecastWatt !== null && roundedTotalLoad !== null;
        return {
            devices,
            deviceLoad: valid ? roundedDeviceLoad : 0,
            forecastWatt: valid ? roundedForecastWatt : 0,
            totalLoad: valid ? roundedTotalLoad : 0,
            totalPlugs,
            precisionInvalidTarget,
            invalidPlugIndex,
            invalidQuantityIndex,
            valid,
        };
    }

    function requiredBatteryAhFraction(powerW, minutes, voltage, efficiency) {
        const numericInputs = [powerW, minutes, voltage, efficiency].map(finiteNumber);
        if (numericInputs.some(value => value === null)
            || [powerW, minutes, voltage, efficiency].some((value, index) => !decimalInputMatchesNumber(value, numericInputs[index]))) return null;
        const p = decimalFraction(powerW), t = decimalFraction(minutes);
        const v = decimalFraction(voltage), e = decimalFraction(efficiency);
        if (!p || !t || !v || !e || p.numerator <= 0n || t.numerator < t.denominator || v.numerator <= 0n
            || e.numerator < 50n * e.denominator || e.numerator > 100n * e.denominator) return null;
        return {
            numerator: p.numerator * t.numerator * 100n * v.denominator * e.denominator,
            denominator: p.denominator * t.denominator * 60n * v.numerator * e.numerator,
        };
    }

    function calculateBatteryAh(powerW, minutes, voltage, efficiency) {
        const requirement = requiredBatteryAhFraction(powerW, minutes, voltage, efficiency);
        if (!requirement || requirement.numerator * 1_000_000n < requirement.denominator) return null;
        const scaledAh = (requirement.numerator * 1_000_000n + requirement.denominator - 1n) / requirement.denominator;
        return fromScaledInteger(scaledAh, 6);
    }

    function resolveActiveBatterySettings(mode, settings) {
        return mode === 'basic'
            ? { voltage: 12, efficiency: 85 }
            : { voltage: settings.voltage, efficiency: settings.efficiency };
    }

    function isBelowAhResolution(powerW, minutes, voltage, efficiency) {
        const requirement = requiredBatteryAhFraction(powerW, minutes, voltage, efficiency);
        return Boolean(requirement && requirement.numerator * 1_000_000n < requirement.denominator);
    }

    function isAhRequirementBeyondOutputRange(powerW, minutes, voltage, efficiency) {
        const requirement = requiredBatteryAhFraction(powerW, minutes, voltage, efficiency);
        if (!requirement || requirement.numerator * 1_000_000n < requirement.denominator) return false;
        const scaledAh = (requirement.numerator * 1_000_000n + requirement.denominator - 1n) / requirement.denominator;
        return fromScaledInteger(scaledAh, 6) === null;
    }

    function calculateRuntimeMinutes(ampHours, voltage, efficiency, powerW) {
        const numericInputs = [ampHours, voltage, efficiency, powerW].map(finiteNumber);
        if (numericInputs.some(value => value === null)
            || [ampHours, voltage, efficiency, powerW].some((value, index) => !decimalInputMatchesNumber(value, numericInputs[index]))) return null;
        const a = decimalFraction(ampHours), v = decimalFraction(voltage);
        const e = decimalFraction(efficiency), p = decimalFraction(powerW);
        if (!a || !v || !e || !p || a.numerator < 0n || v.numerator <= 0n || p.numerator <= 0n
            || e.numerator < 50n * e.denominator || e.numerator > 100n * e.denominator) return null;
        const ah = finiteNumber(ampHours), volts = finiteNumber(voltage);
        const percent = finiteNumber(efficiency), power = finiteNumber(powerW);
        const numerator = a.numerator * v.numerator * e.numerator * 60n * p.denominator;
        const denominator = a.denominator * v.denominator * e.denominator * 100n * p.numerator;
        const hundredthsNumerator = numerator * 100n;
        const roundedHundredths = (hundredthsNumerator * 2n + denominator) / (denominator * 2n);
        if (ah > 0 && roundedHundredths === 0n) {
            let exactMinutes = (ah / power) * volts * (percent / 100) * 60;
            if (!Number.isFinite(exactMinutes) || exactMinutes === 0) {
                exactMinutes = Math.exp(Math.log(ah) - Math.log(power) + Math.log(volts) + Math.log(percent / 100) + Math.log(60));
            }
            return Number.isFinite(exactMinutes) && exactMinutes > 0 ? exactMinutes : null;
        }
        return fromScaledInteger(roundedHundredths, 2);
    }

    function buildRuntimeCurve(ampHours, voltage, efficiency, currentLoadW) {
        const current = finiteNumber(currentLoadW);
        if (current === null || !decimalInputMatchesNumber(currentLoadW, current) || current <= 0
            || calculateRuntimeMinutes(ampHours, voltage, efficiency, current) === null) return [];
        const loads = [...new Set([50, 100, 150, 200, 250, 300, current])].sort((a, b) => a - b);
        return loads.map(loadW => ({
            loadW,
            runtimeMinutes: calculateRuntimeMinutes(ampHours, voltage, efficiency, loadW),
            currentLoad: loadW === current,
        })).filter(point => Number.isFinite(point.runtimeMinutes));
    }

    function recommendUpsVA(loadW) {
        const load = finiteNumber(loadW);
        if (load === null) return null;
        const watts = decimalFraction(loadW);
        if (!watts || !decimalInputMatchesNumber(loadW, load)) return null;
        if (watts.numerator <= 0n) return 0;
        const powerFactor = decimalFraction(DEFAULT_POWER_FACTOR);
        const headroom = decimalFraction(1.3);
        const numerator = watts.numerator * powerFactor.denominator * headroom.numerator;
        const denominator = watts.denominator * powerFactor.numerator * headroom.denominator * 100n;
        const vaUnits = (numerator + denominator - 1n) / denominator;
        const recommendationUnits = vaUnits * 100n;
        const recommendation = Number(recommendationUnits);
        if (!Number.isFinite(recommendation) || BigInt(recommendation) !== recommendationUnits) return null;
        return recommendation;
    }

    function planOutlets(totalPlugs) {
        const count = finiteNumber(totalPlugs);
        if (count === null || !Number.isSafeInteger(count) || count <= 0) return { requiredUpsCount: 0, outletsPerUps: 0 };
        const configs = [4, 6, 8, 10, 12];
        const outletsPerUps = configs.find(outlets => outlets >= count) || 0;
        return { requiredUpsCount: outletsPerUps ? 1 : Math.ceil(count / 12), outletsPerUps };
    }

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function invalidImport(message) {
        const error = new Error(message);
        error.name = 'InvalidImportDataError';
        return error;
    }

    function invalidRuntimeCurve(message) {
        const error = new Error(message);
        error.name = 'InvalidRuntimeCurveError';
        return error;
    }

    function runtimeCurveImportFailureMessage(error, existingModel) {
        const details = error && typeof error.message === 'string' ? error.message : 'ตรวจสอบไฟล์และข้อมูลรุ่น';
        const retainedCurve = typeof existingModel === 'string' && existingModel.trim()
            ? `ยังใช้เส้นโค้งเดิมของ ${existingModel} ต่อ`
            : 'ยังไม่มีเส้นโค้งที่ใช้งาน';
        return `นำเข้าไม่ได้: ${details} · ${retainedCurve}`;
    }

    function normalizeRuntimeCurvePoints(points) {
        if (!Array.isArray(points) || points.length < 2 || points.length > 1000) return null;
        const normalized = [];
        for (const point of points) {
            if (!point || typeof point !== 'object' || Array.isArray(point)) return null;
            const loadW = finiteNumber(point.loadW);
            const runtimeMinutes = finiteNumber(point.runtimeMinutes);
            if (loadW === null || runtimeMinutes === null
                || !decimalInputMatchesNumber(point.loadW, loadW)
                || !decimalInputMatchesNumber(point.runtimeMinutes, runtimeMinutes)
                || loadW <= 0 || runtimeMinutes <= 0
                || loadW >= 1e21 || runtimeMinutes >= 1e21) return null;
            normalized.push({ loadW, runtimeMinutes });
        }
        normalized.sort((a, b) => a.loadW - b.loadW);
        for (let index = 1; index < normalized.length; index++) {
            if (normalized[index].loadW <= normalized[index - 1].loadW
                || normalized[index].runtimeMinutes > normalized[index - 1].runtimeMinutes) return null;
        }
        return normalized;
    }

    function parseRuntimeCurveCsv(csvText) {
        if (typeof csvText !== 'string' || utf8ByteLength(csvText) > 256_000) throw invalidRuntimeCurve('ไฟล์ CSV ไม่ถูกต้องหรือมีขนาดใหญ่เกินไป');
        const records = [];
        let row = [];
        let field = '';
        let inQuotes = false;
        let afterQuote = false;
        const commitField = () => {
            row.push(field.trim());
            field = '';
            afterQuote = false;
        };
        const commitRow = () => {
            commitField();
            if (row.some(value => value !== '')) records.push(row);
            row = [];
        };
        const source = csvText.replace(/^\uFEFF/, '');
        for (let index = 0; index < source.length; index++) {
            const character = source[index];
            if (inQuotes) {
                if (character === '"' && source[index + 1] === '"') {
                    field += '"';
                    index++;
                } else if (character === '"') {
                    inQuotes = false;
                    afterQuote = true;
                } else {
                    field += character;
                }
                continue;
            }
            if (character === ',') {
                commitField();
            } else if (character === '\n' || character === '\r') {
                if (character === '\r' && source[index + 1] === '\n') index++;
                commitRow();
            } else if (character === '"') {
                if (field.trim() !== '' || afterQuote) throw invalidRuntimeCurve('รูปแบบเครื่องหมายคำพูดใน CSV ไม่ถูกต้อง');
                field = '';
                inQuotes = true;
            } else if (afterQuote) {
                if (!/\s/.test(character)) throw invalidRuntimeCurve('รูปแบบเครื่องหมายคำพูดใน CSV ไม่ถูกต้อง');
            } else {
                field += character;
            }
        }
        if (inQuotes) throw invalidRuntimeCurve('รูปแบบเครื่องหมายคำพูดใน CSV ไม่ถูกต้อง');
        if (row.length > 0 || field !== '' || afterQuote) commitRow();
        if (records.length < 3 || records.length > 1001) throw invalidRuntimeCurve('CSV ต้องมีอย่างน้อย 2 จุดและไม่เกิน 1000 จุด');
        const header = records[0].map(value => value.toLowerCase());
        if (header.length !== 2 || header[0] !== 'load_w' || header[1] !== 'runtime_minutes') {
            throw invalidRuntimeCurve('หัวตารางต้องเป็น load_w,runtime_minutes');
        }
        const rows = records.slice(1).map(values => {
            if (values.length !== 2) throw invalidRuntimeCurve('แต่ละแถวต้องมี Load W และ Runtime นาที');
            return { loadW: values[0], runtimeMinutes: values[1] };
        });
        const points = normalizeRuntimeCurvePoints(rows);
        if (!points) throw invalidRuntimeCurve('จุดข้อมูลต้องเป็นตัวเลขบวก โหลดไม่ซ้ำ และ Runtime ต้องไม่เพิ่มเมื่อโหลดสูงขึ้น');
        return points;
    }

    function normalizeRuntimeCurveData(curve) {
        if (curve === undefined || curve === null) return null;
        if (typeof curve !== 'object' || Array.isArray(curve)) throw invalidRuntimeCurve('ข้อมูลกราฟ Runtime ไม่ถูกต้อง');
        const model = typeof curve.model === 'string' ? curve.model.trim() : '';
        const batteryConfig = typeof curve.batteryConfig === 'string' ? curve.batteryConfig.trim() : '';
        const source = typeof curve.source === 'string' ? curve.source.trim() : '';
        const conditions = curve.conditions === undefined || curve.conditions === null
            ? '' : typeof curve.conditions === 'string' ? curve.conditions.trim() : null;
        const points = normalizeRuntimeCurvePoints(curve.points);
        if (!model || model.length > 160 || !batteryConfig || batteryConfig.length > 240
            || !source || source.length > 2048 || conditions === null || conditions.length > 1024 || !points) {
            throw invalidRuntimeCurve('ระบุรุ่น UPS ชุดแบตเตอรี่ แหล่งข้อมูล และจุด Runtime ให้ถูกต้อง');
        }
        return { model, batteryConfig, source, conditions, points };
    }

    function runtimeCurveMetadataMatches(curve, metadata) {
        if (!curve || !metadata) return false;
        return ['model', 'batteryConfig', 'source', 'conditions'].every(key =>
            (typeof curve[key] === 'string' ? curve[key].trim() : '')
            === (typeof metadata[key] === 'string' ? metadata[key].trim() : '')
        );
    }

    function calculateRuntimeFromCurve(inputPoints, currentLoadW, preservePrecision = false) {
        const points = normalizeRuntimeCurvePoints(inputPoints);
        const load = finiteNumber(currentLoadW);
        if (!points || load === null || !decimalInputMatchesNumber(currentLoadW, load) || load < points[0].loadW
            || load > points[points.length - 1].loadW) return null;
        const exactPoint = points.find(point => point.loadW === load);
        if (exactPoint) return exactPoint.runtimeMinutes;
        let upperIndex = points.findIndex(point => point.loadW > load);
        if (upperIndex <= 0) return null;
        const lower = points[upperIndex - 1], upper = points[upperIndex];
        const loadFraction = decimalFraction(load);
        const lowerLoad = decimalFraction(lower.loadW), upperLoad = decimalFraction(upper.loadW);
        const lowerRuntime = decimalFraction(lower.runtimeMinutes), upperRuntime = decimalFraction(upper.runtimeMinutes);
        const distanceNumerator = loadFraction.numerator * lowerLoad.denominator - lowerLoad.numerator * loadFraction.denominator;
        const distanceDenominator = loadFraction.denominator * lowerLoad.denominator;
        const spanNumerator = upperLoad.numerator * lowerLoad.denominator - lowerLoad.numerator * upperLoad.denominator;
        const spanDenominator = upperLoad.denominator * lowerLoad.denominator;
        const runtimeDropNumerator = lowerRuntime.numerator * upperRuntime.denominator - upperRuntime.numerator * lowerRuntime.denominator;
        const runtimeDropDenominator = lowerRuntime.denominator * upperRuntime.denominator;
        const resultNumerator = lowerRuntime.numerator * runtimeDropDenominator * spanNumerator * distanceDenominator
            - runtimeDropNumerator * distanceNumerator * lowerRuntime.denominator * spanDenominator;
        const resultDenominator = lowerRuntime.denominator * runtimeDropDenominator * spanNumerator * distanceDenominator;
        const preciseRuntime = () => {
            // Convert the exact fraction with 17 significant decimal digits, including subnormal times.
            let exponent = resultNumerator.toString().length - resultDenominator.toString().length;
            const belowPower = exponent >= 0
                ? resultNumerator < resultDenominator * (10n ** BigInt(exponent))
                : resultNumerator * (10n ** BigInt(-exponent)) < resultDenominator;
            if (belowPower) exponent--;
            const places = Math.max(0, 16 - exponent);
            const preciseScaled = roundFractionToScaledInteger(resultNumerator, resultDenominator, places);
            const precise = Number(scaledIntegerText(preciseScaled, places));
            return Number.isFinite(precise) && precise > 0 ? precise : null;
        };
        if (preservePrecision) return preciseRuntime();
        const scaled = roundFractionToScaledInteger(resultNumerator, resultDenominator, 2);
        if (scaled === null) return null;
        if (scaled > 0n) return fromScaledInteger(scaled, 2) ?? preciseRuntime();
        return preciseRuntime();
    }

    function buildManufacturerRuntimeCurve(inputPoints, currentLoadW) {
        const points = normalizeRuntimeCurvePoints(inputPoints);
        const current = finiteNumber(currentLoadW);
        if (!points || current === null || !decimalInputMatchesNumber(currentLoadW, current)
            || calculateRuntimeFromCurve(points, current) === null) return [];
        const curve = points.map(point => ({ ...point, currentLoad: point.loadW === current }));
        if (!curve.some(point => point.currentLoad)) {
            curve.push({
                loadW: current,
                runtimeMinutes: calculateRuntimeFromCurve(points, current, true),
                currentLoad: true,
            });
            curve.sort((a, b) => a.loadW - b.loadW);
        }
        return curve;
    }

    function wattsToMicroWatts(watts) {
        const fraction = decimalFraction(watts);
        if (!fraction) return null;
        return roundFractionToScaledInteger(fraction.numerator, fraction.denominator, 6);
    }

    function cloneRuntimeCurve(curve) {
        if (!curve) return null;
        return {
            model: curve.model,
            batteryConfig: curve.batteryConfig,
            source: curve.source,
            conditions: curve.conditions,
            points: Array.isArray(curve.points) ? curve.points.map(point => ({
                loadW: point.loadW,
                runtimeMinutes: point.runtimeMinutes,
            })) : [],
        };
    }

    function groupHasRuntimeFields(group) {
        return Boolean(group && typeof group === 'object' && (
            Object.prototype.hasOwnProperty.call(group, 'runtimeBatteryAh')
            || Object.prototype.hasOwnProperty.call(group, 'runtimeSource')
            || Object.prototype.hasOwnProperty.call(group, 'runtimeCurve')
        ));
    }

    function normalizeGroupRuntimeBatteryAh(value) {
        if (value === undefined) return undefined;
        if (value === null || value === '') return null;
        const runtimeBatteryAh = finiteNumber(value);
        const fraction = decimalFraction(value);
        if (runtimeBatteryAh === null || !fraction || !decimalInputMatchesNumber(value, runtimeBatteryAh)
            || fraction.numerator < 0n) {
            throw invalidImport('ค่าความจุแบตเตอรี่ของกลุ่มไม่ถูกต้อง');
        }
        return runtimeBatteryAh;
    }

    function normalizeDeviceGroups(groups) {
        if (groups === undefined || groups === null) return [];
        if (!Array.isArray(groups)) throw invalidImport('ข้อมูลกลุ่มอุปกรณ์ไม่ถูกต้อง');
        if (groups.length > MAX_GROUPS) throw invalidImport(`กลุ่มอุปกรณ์เกินขีดจำกัด ${MAX_GROUPS} กลุ่ม`);
        const ids = new Set();
        const names = new Set();
        return groups.map(group => {
            if (!group || typeof group !== 'object' || Array.isArray(group)) {
                throw invalidImport('ข้อมูลกลุ่มอุปกรณ์ไม่ถูกต้อง');
            }
            const id = typeof group.id === 'string' ? group.id.trim() : '';
            const name = typeof group.name === 'string' ? group.name.trim() : '';
            if (!id || id.length > MAX_GROUP_ID_LENGTH) throw invalidImport('รหัสกลุ่มไม่ถูกต้อง');
            if (!name) throw invalidImport('ชื่อกลุ่มต้องไม่ว่าง');
            if (name.length > MAX_GROUP_NAME_LENGTH) {
                throw invalidImport(`ชื่อกลุ่มยาวเกิน ${MAX_GROUP_NAME_LENGTH} ตัวอักษร`);
            }
            if (ids.has(id)) throw invalidImport('รหัสกลุ่มซ้ำ');
            if (names.has(name)) throw invalidImport('ชื่อกลุ่มซ้ำ');
            ids.add(id);
            names.add(name);
            const normalized = { id, name };
            if (Object.prototype.hasOwnProperty.call(group, 'runtimeBatteryAh')) {
                normalized.runtimeBatteryAh = normalizeGroupRuntimeBatteryAh(group.runtimeBatteryAh);
            }
            if (Object.prototype.hasOwnProperty.call(group, 'runtimeSource')) {
                const runtimeSource = group.runtimeSource === undefined || group.runtimeSource === null
                    ? 'formula' : group.runtimeSource;
                if (!['formula', 'manufacturer'].includes(runtimeSource)) {
                    throw invalidImport('แหล่งข้อมูล Runtime ของกลุ่มไม่ถูกต้อง');
                }
                normalized.runtimeSource = runtimeSource;
            }
            if (Object.prototype.hasOwnProperty.call(group, 'runtimeCurve')) {
                try {
                    normalized.runtimeCurve = normalizeRuntimeCurveData(group.runtimeCurve);
                } catch (error) {
                    throw invalidImport('ข้อมูลกราฟ Runtime ของกลุ่มไม่ถูกต้อง');
                }
            }
            if (Object.prototype.hasOwnProperty.call(group, 'backupTime') && group.backupTime !== null && group.backupTime !== '') {
                const backupTime = finiteNumber(group.backupTime);
                const fraction = decimalFraction(group.backupTime);
                if (backupTime === null || !fraction || !decimalInputMatchesNumber(group.backupTime, backupTime) || backupTime < 1) {
                    throw invalidImport('เวลาสำรองของกลุ่มไม่ถูกต้อง');
                }
                normalized.backupTime = backupTime;
            }
            if (Object.prototype.hasOwnProperty.call(group, 'voltage') && group.voltage !== null && group.voltage !== '') {
                const voltage = finiteNumber(group.voltage);
                const fraction = decimalFraction(group.voltage);
                const supported = fraction && [12n, 24n, 48n].some(value => fraction.numerator === value * fraction.denominator);
                if (voltage === null || !supported || !decimalInputMatchesNumber(group.voltage, voltage)) {
                    throw invalidImport('แรงดันแบตเตอรี่ของกลุ่มไม่ถูกต้อง');
                }
                normalized.voltage = voltage;
            }
            const hasForecastValue = Object.prototype.hasOwnProperty.call(group, 'forecastValue')
                && group.forecastValue !== null && group.forecastValue !== '';
            const hasForecastUnit = Object.prototype.hasOwnProperty.call(group, 'forecastUnit')
                && group.forecastUnit !== null && group.forecastUnit !== '';
            if (hasForecastValue || hasForecastUnit) {
                const forecastValue = hasForecastValue ? finiteNumber(group.forecastValue) : 0;
                const fraction = hasForecastValue ? decimalFraction(group.forecastValue) : decimalFraction(0);
                const forecastUnit = hasForecastUnit ? group.forecastUnit : '%';
                if (forecastValue === null || !fraction || (hasForecastValue && !decimalInputMatchesNumber(group.forecastValue, forecastValue))
                    || fraction.numerator < 0n || !['%', 'W'].includes(forecastUnit)) {
                    throw invalidImport('ค่า Forecast ของกลุ่มไม่ถูกต้อง');
                }
                normalized.forecastValue = forecastValue;
                normalized.forecastUnit = forecastUnit;
            }
            return normalized;
        });
    }

    function applySiteRuntimeCurveToGroups(groups, runtimeSource, runtimeCurve) {
        if (!Array.isArray(groups) || !groups.length || runtimeSource !== 'manufacturer' || !runtimeCurve) {
            return groups;
        }
        return groups.map(group => {
            if (groupHasRuntimeFields(group) && (group.runtimeCurve || group.runtimeSource)) return group;
            return {
                ...group,
                runtimeBatteryAh: group.runtimeBatteryAh === undefined ? null : group.runtimeBatteryAh,
                runtimeSource: 'manufacturer',
                runtimeCurve: cloneRuntimeCurve(runtimeCurve),
            };
        });
    }

    function serializeExportGroups(groups) {
        if (!Array.isArray(groups)) return [];
        return groups.filter(group => group && typeof group.id === 'string' && group.id.trim()
            && typeof group.name === 'string' && group.name.trim())
            .map(group => {
                const serialized = { id: group.id.trim(), name: group.name.trim() };
                if (!groupHasRuntimeFields(group)) {
                    copyGroupOverrides(group, serialized);
                    return serialized;
                }
                serialized.runtimeBatteryAh = group.runtimeBatteryAh === undefined || group.runtimeBatteryAh === ''
                    ? null : canonicalNumericOrRaw(group.runtimeBatteryAh);
                serialized.runtimeSource = group.runtimeSource === 'manufacturer' ? 'manufacturer' : 'formula';
                try {
                    serialized.runtimeCurve = group.runtimeSource === 'manufacturer'
                        ? normalizeRuntimeCurveData(group.runtimeCurve)
                        : null;
                } catch (error) {
                    serialized.runtimeCurve = null;
                }
                copyGroupOverrides(group, serialized);
                return serialized;
            });
    }

    function copyGroupOverrides(group, target) {
        if (group.backupTime !== undefined && group.backupTime !== null && group.backupTime !== '') {
            target.backupTime = canonicalNumericOrRaw(group.backupTime);
        }
        if (group.voltage !== undefined && group.voltage !== null && group.voltage !== '') {
            target.voltage = canonicalNumericOrRaw(group.voltage);
        }
        if (group.forecastValue !== undefined && group.forecastValue !== null && group.forecastValue !== '') {
            target.forecastValue = canonicalNumericOrRaw(group.forecastValue);
            target.forecastUnit = group.forecastUnit === 'W' ? 'W' : '%';
        }
        return target;
    }

    function groupHasForecastOverride(group) {
        return Boolean(group && group.forecastValue !== undefined && group.forecastValue !== null && group.forecastValue !== '');
    }

    function groupHasSettingOverrides(group) {
        return Boolean(group && (
            (group.backupTime !== undefined && group.backupTime !== null && group.backupTime !== '')
            || (group.voltage !== undefined && group.voltage !== null && group.voltage !== '')
            || groupHasForecastOverride(group)
        ));
    }

    function normalizeSiteName(value) {
        if (value === undefined || value === null) return '';
        if (typeof value !== 'string') throw invalidImport('ชื่อไซต์หรือลูกค้าไม่ถูกต้อง');
        const name = value.trim();
        if (name.length > MAX_SITE_NAME_LENGTH) {
            throw invalidImport(`ชื่อไซต์หรือลูกค้ายาวเกิน ${MAX_SITE_NAME_LENGTH} ตัวอักษร`);
        }
        return name;
    }

    function splitWattForecast(groupBreakdowns, siteForecastWatt, siteDeviceLoad) {
        const siteForecastMicro = wattsToMicroWatts(siteForecastWatt);
        const siteLoadMicro = wattsToMicroWatts(siteDeviceLoad);
        const loaded = groupBreakdowns.filter(group => group.deviceLoad > 0);
        let remainingForecast = siteForecastMicro;
        loaded.forEach((group, index) => {
            const groupLoadMicro = wattsToMicroWatts(group.deviceLoad);
            let share = 0n;
            if (siteForecastMicro !== null && groupLoadMicro !== null && siteLoadMicro !== null && siteLoadMicro > 0n) {
                share = index === loaded.length - 1
                    ? remainingForecast
                    : roundFractionToScaledInteger(siteForecastMicro * groupLoadMicro, siteLoadMicro, 0);
                if (share === null) share = 0n;
                remainingForecast -= share;
            }
            const forecastWatt = fromScaledInteger(share, 6);
            const totalLoad = forecastWatt === null || groupLoadMicro === null
                ? null : fromScaledInteger(groupLoadMicro + share, 6);
            group.forecastWatt = forecastWatt === null ? 0 : forecastWatt;
            group.totalLoad = totalLoad === null ? 0 : totalLoad;
            group.valid = forecastWatt !== null && totalLoad !== null;
        });
    }

    function calculateGroupedLoadBreakdown(inputDevices, inputGroups, forecastValue, forecastUnit) {
        const site = calculateLoadBreakdown(inputDevices, forecastValue, forecastUnit);
        const groups = Array.isArray(inputGroups) ? inputGroups : [];
        if (!groups.length) return { site, groups: [] };
        const devices = Array.isArray(inputDevices) ? inputDevices : [];
        const resolvedForecastUnit = forecastUnit === undefined || forecastUnit === null || forecastUnit === ''
            ? '%' : forecastUnit;
        const anyForecastOverride = groups.some(groupHasForecastOverride);
        const groupBreakdowns = groups.map(group => {
            const groupDevices = devices.filter(device => device && device.groupId === group.id);
            const override = groupHasForecastOverride(group);
            if (override) {
                const breakdown = calculateLoadBreakdown(
                    groupDevices,
                    group.forecastValue,
                    group.forecastUnit === 'W' ? 'W' : '%',
                );
                return {
                    id: group.id,
                    name: group.name,
                    devices: breakdown.devices,
                    deviceLoad: breakdown.deviceLoad,
                    forecastWatt: breakdown.forecastWatt,
                    totalLoad: breakdown.totalLoad,
                    totalPlugs: breakdown.totalPlugs,
                    valid: breakdown.valid,
                    forecastSource: 'group',
                };
            }
            if (resolvedForecastUnit !== 'W') {
                const breakdown = calculateLoadBreakdown(groupDevices, forecastValue, resolvedForecastUnit);
                return {
                    id: group.id,
                    name: group.name,
                    devices: breakdown.devices,
                    deviceLoad: breakdown.deviceLoad,
                    forecastWatt: breakdown.forecastWatt,
                    totalLoad: breakdown.totalLoad,
                    totalPlugs: breakdown.totalPlugs,
                    valid: breakdown.valid,
                    forecastSource: 'site',
                };
            }
            const deviceOnly = calculateLoadBreakdown(groupDevices, 0, '%');
            return {
                id: group.id,
                name: group.name,
                devices: deviceOnly.devices,
                deviceLoad: deviceOnly.deviceLoad,
                forecastWatt: 0,
                totalLoad: deviceOnly.deviceLoad,
                totalPlugs: deviceOnly.totalPlugs,
                valid: deviceOnly.valid,
                forecastSource: 'site',
            };
        });
        if (resolvedForecastUnit === 'W' && site.valid && groupBreakdowns.every(group => group.valid)) {
            if (!anyForecastOverride) {
                splitWattForecast(groupBreakdowns, site.forecastWatt, site.deviceLoad);
            } else {
                const inheriting = groupBreakdowns.filter(group => group.forecastSource !== 'group');
                const inheritingLoad = inheriting.reduce((sum, group) => sum + group.deviceLoad, 0);
                splitWattForecast(inheriting, site.forecastWatt, inheritingLoad);
            }
        }
        if (groupBreakdowns.some(group => !group.valid)) site.valid = false;
        if (anyForecastOverride && site.valid && groupBreakdowns.every(group => group.valid)) {
            const forecastMicro = groupBreakdowns.reduce((sum, group) => {
                const part = wattsToMicroWatts(group.forecastWatt);
                return sum === null || part === null ? null : sum + part;
            }, 0n);
            const loadMicro = wattsToMicroWatts(site.deviceLoad);
            const forecastWatt = forecastMicro === null ? null : fromScaledInteger(forecastMicro, 6);
            const totalLoad = forecastMicro === null || loadMicro === null
                ? null : fromScaledInteger(loadMicro + forecastMicro, 6);
            if (forecastWatt !== null && totalLoad !== null) {
                site.forecastWatt = forecastWatt;
                site.totalLoad = totalLoad;
            } else {
                site.valid = false;
            }
        }
        return { site, groups: groupBreakdowns };
    }

    function calculateGroupUpsSizing(groupBreakdown, options = {}) {
        const breakdown = groupBreakdown && typeof groupBreakdown === 'object' ? groupBreakdown : {};
        const loadValid = options.loadValid !== false && breakdown.valid !== false;
        const totalLoad = loadValid ? finiteNumber(breakdown.totalLoad) : 0;
        const totalPlugs = finiteNumber(breakdown.totalPlugs);
        const forecastWatt = loadValid ? finiteNumber(breakdown.forecastWatt) : 0;
        const backupTime = options.backupTime;
        const voltage = options.voltage;
        const efficiency = options.efficiency;
        const runtimeVoltage = options.runtimeVoltage ?? voltage;
        const runtimeEfficiency = options.runtimeEfficiency ?? efficiency;
        const batteryAh = loadValid && totalLoad > 0
            ? calculateBatteryAh(totalLoad, backupTime, voltage, efficiency)
            : null;
        const runtimeSource = options.runtimeSource === 'manufacturer' ? 'manufacturer' : 'formula';
        const autoFilled = Boolean(options.runtimeBatteryWasAutoFilled)
            || options.runtimeBatteryAh === undefined
            || options.runtimeBatteryAh === null
            || options.runtimeBatteryAh === '';
        let runtimeBatteryAh = null;
        let runtimeMinutes = null;
        if (loadValid && totalLoad > 0) {
            if (runtimeSource === 'manufacturer') {
                runtimeMinutes = options.runtimeCurvePoints
                    ? calculateRuntimeFromCurve(options.runtimeCurvePoints, totalLoad)
                    : null;
            } else {
                runtimeBatteryAh = autoFilled ? batteryAh : finiteNumber(options.runtimeBatteryAh);
                runtimeMinutes = runtimeBatteryAh === null
                    ? null
                    : calculateRuntimeMinutes(runtimeBatteryAh, runtimeVoltage, runtimeEfficiency, totalLoad);
            }
        }
        return {
            loadValid,
            totalLoad: totalLoad === null ? 0 : totalLoad,
            totalPlugs: totalPlugs === null ? 0 : totalPlugs,
            forecastWatt: forecastWatt === null ? 0 : forecastWatt,
            batteryAh,
            runtimeMinutes,
            runtimeBatteryAh,
        };
    }

    function normalizeImportData(data) {
        if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.devices) || !data.calculatedData || typeof data.calculatedData !== 'object' || Array.isArray(data.calculatedData)) {
            throw invalidImport('รูปแบบไฟล์ไม่ถูกต้อง');
        }
        if (data.devices.length > MAX_DEVICES) throw invalidImport(`ไฟล์มีอุปกรณ์เกินขีดจำกัด ${MAX_DEVICES} รายการ`);
        if (data.version !== undefined && data.version !== null) {
            if (typeof data.version !== 'string' || !/^1\.[0-9]$/.test(data.version)) {
                throw invalidImport(`ไม่รองรับเวอร์ชันไฟล์ ${String(data.version)}`);
            }
        }
        let mode = data.mode === undefined || data.mode === null ? null : data.mode;
        if (mode !== null && !['basic', 'enterprise'].includes(mode)) throw invalidImport('โหมดการใช้งานไม่ถูกต้อง');
        let siteName = '';
        try {
            siteName = normalizeSiteName(data.siteName);
        } catch (error) {
            throw error.name === 'InvalidImportDataError' ? error : invalidImport('ชื่อไซต์หรือลูกค้าไม่ถูกต้อง');
        }
        const runtimeSource = data.runtimeSource === undefined || data.runtimeSource === null ? 'formula' : data.runtimeSource;
        if (!['formula', 'manufacturer'].includes(runtimeSource)) throw invalidImport('แหล่งข้อมูล Runtime ไม่ถูกต้อง');
        let runtimeCurve;
        try {
            runtimeCurve = normalizeRuntimeCurveData(data.runtimeCurve);
        } catch (error) {
            throw invalidImport('ข้อมูลกราฟ Runtime ไม่ถูกต้อง');
        }
        if (runtimeSource === 'manufacturer' && !runtimeCurve && !(Array.isArray(data.groups) && data.groups.length)) {
            throw invalidImport('ต้องแนบกราฟ Runtime ของผู้ผลิต');
        }
        let groups;
        try {
            groups = applySiteRuntimeCurveToGroups(normalizeDeviceGroups(data.groups), runtimeSource, runtimeCurve);
        } catch (error) {
            throw error.name === 'InvalidImportDataError' ? error : invalidImport('ข้อมูลกลุ่มอุปกรณ์ไม่ถูกต้อง');
        }
        if (groups.some(group => group.runtimeSource === 'manufacturer')) {
            if (mode === 'basic') throw invalidImport('ต้องใช้โหมด Enterprise กับกราฟ Runtime ของผู้ผลิต');
        }
        const groupIds = new Set(groups.map(group => group.id));
        const devices = data.devices.map(device => {
            if (!device || typeof device !== 'object' || Array.isArray(device)) throw invalidImport('ข้อมูลอุปกรณ์ไม่ถูกต้อง');
            if (device.name !== undefined && typeof device.name !== 'string') throw invalidImport('ชื่ออุปกรณ์ไม่ถูกต้อง');
            if (typeof device.name === 'string' && device.name.length > MAX_DEVICE_NAME_LENGTH) {
                throw invalidImport(`ชื่ออุปกรณ์ยาวเกิน ${MAX_DEVICE_NAME_LENGTH} ตัวอักษร`);
            }
            const rawLoad = device.load;
            const load = finiteNumber(rawLoad);
            const loadFraction = decimalFraction(rawLoad);
            const rawQuantity = device.quantity === undefined ? 1 : device.quantity;
            const quantity = finiteNumber(rawQuantity);
            const rawPlugs = device.plugs === undefined ? 1 : device.plugs;
            const plugs = finiteNumber(rawPlugs);
            if (quantity === null || !decimalInputMatchesNumber(rawQuantity, quantity)
                || !Number.isSafeInteger(quantity) || quantity < 1) {
                throw invalidImport('จำนวนอุปกรณ์ไม่ถูกต้อง');
            }
            if (load === null || !loadFraction || !decimalInputMatchesNumber(rawLoad, load)
                || (typeof rawLoad === 'number' && Number.isInteger(load) && !Number.isSafeInteger(load)) || loadFraction.numerator < 0n
                || plugs === null || !decimalInputMatchesNumber(rawPlugs, plugs) || !Number.isSafeInteger(plugs)
                || plugs < 1 || !['W', 'VA'].includes(device.unit ?? 'W')) {
                throw invalidImport('ข้อมูลโหลดหรือจำนวนปลั๊กไม่ถูกต้อง');
            }
            const normalized = { name: String(device.name ?? ''), load, unit: device.unit ?? 'W', quantity, plugs };
            if (groups.length) {
                const groupId = typeof device.groupId === 'string' ? device.groupId.trim() : '';
                if (!groupId || !groupIds.has(groupId)) throw invalidImport('อุปกรณ์ต้องอยู่ในกลุ่มที่มีอยู่');
                normalized.groupId = groupId;
            }
            if (device.plugGroups !== undefined) {
                try {
                    normalized.plugGroups = normalizePlugGroups(device.plugGroups, plugs);
                } catch (error) {
                    throw invalidImport(error.message);
                }
            }
            return normalized;
        });
        const sourceSettings = data.settings === undefined || data.settings === null ? {} : data.settings;
        if (typeof sourceSettings !== 'object' || Array.isArray(sourceSettings)) throw invalidImport('ค่าตั้งค่าแบตเตอรี่ไม่ถูกต้อง');
        const runtimeBatteryValue = sourceSettings.runtimeBatteryAh;
        const runtimeBatteryAh = runtimeBatteryValue === undefined || runtimeBatteryValue === null
            ? null : finiteNumber(runtimeBatteryValue);
        const rawBackupTime = sourceSettings.backupTime ?? data.calculatedData.backupTime ?? 60;
        const rawVoltage = sourceSettings.voltage ?? data.calculatedData.voltage ?? 12;
        const rawEfficiency = sourceSettings.efficiency ?? data.calculatedData.efficiency ?? 85;
        const backupTimeFraction = decimalFraction(rawBackupTime);
        const voltageFraction = decimalFraction(rawVoltage);
        const efficiencyFraction = decimalFraction(rawEfficiency);
        const runtimeBatteryFraction = runtimeBatteryValue === undefined || runtimeBatteryValue === null
            ? null : decimalFraction(runtimeBatteryValue);
        const settings = {
            backupTime: finiteNumber(rawBackupTime),
            voltage: finiteNumber(rawVoltage),
            efficiency: finiteNumber(rawEfficiency),
            runtimeBatteryAh,
        };
        const supportedVoltage = voltageFraction && [12n, 24n, 48n].some(value => voltageFraction.numerator === value * voltageFraction.denominator);
        if (settings.backupTime === null || !decimalInputMatchesNumber(rawBackupTime, settings.backupTime) || settings.backupTime < 1
            || !supportedVoltage || settings.voltage === null || !decimalInputMatchesNumber(rawVoltage, settings.voltage)
            || settings.efficiency === null || !decimalInputMatchesNumber(rawEfficiency, settings.efficiency)
            || !efficiencyFraction || efficiencyFraction.numerator < 50n * efficiencyFraction.denominator || efficiencyFraction.numerator > 100n * efficiencyFraction.denominator
            || (runtimeBatteryValue !== undefined && runtimeBatteryValue !== null && (settings.runtimeBatteryAh === null || !runtimeBatteryFraction || !decimalInputMatchesNumber(runtimeBatteryValue, settings.runtimeBatteryAh) || runtimeBatteryFraction.numerator < 0n))) {
            throw invalidImport('ค่าตั้งค่าแบตเตอรี่ไม่ถูกต้อง');
        }
        if (data.forecast !== undefined && data.forecast !== null && (typeof data.forecast !== 'object' || Array.isArray(data.forecast))) {
            throw invalidImport('ค่า Forecast ไม่ถูกต้อง');
        }
        const forecastSource = data.forecast && typeof data.forecast === 'object' ? data.forecast : null;
        const legacyForecast = data.forecastWatt ?? data.calculatedData.forecastWatt ?? 0;
        const hasForecastValue = Boolean(forecastSource && forecastSource.value !== undefined && forecastSource.value !== null);
        const hasForecastWatt = Boolean(forecastSource && forecastSource.watt !== undefined && forecastSource.watt !== null);
        const rawForecastValue = hasForecastValue
            ? forecastSource.value
            : hasForecastWatt ? forecastSource.watt : legacyForecast;
        const forecastNumber = finiteNumber(rawForecastValue);
        const forecastFraction = decimalFraction(rawForecastValue);
        const forecastUnit = hasForecastValue
            ? forecastSource.unit ?? '%'
            : hasForecastWatt || legacyForecast !== 0
                ? 'W'
                : forecastSource?.unit ?? '%';
        if (forecastNumber === null || !forecastFraction || !decimalInputMatchesNumber(rawForecastValue, forecastNumber)
            || (typeof rawForecastValue === 'number' && Number.isInteger(forecastNumber) && !Number.isSafeInteger(forecastNumber))
            || forecastFraction.numerator < 0n || !['%', 'W'].includes(forecastUnit)) {
            throw invalidImport('ค่า Forecast ไม่ถูกต้อง');
        }
        const breakdown = calculateLoadBreakdown(devices, rawForecastValue, forecastUnit);
        if (!breakdown.valid) throw invalidImport('โหลดรวมอยู่นอกขอบเขตที่คำนวณได้');
        if (mode === null) {
            const hasEnterpriseMarkers = runtimeSource === 'manufacturer'
                || groups.some(group => group.runtimeSource === 'manufacturer')
                || devices.some(device => device.unit === 'VA' || device.plugs !== 1)
                || forecastNumber > 0
                || groups.some(group => group.voltage !== undefined || groupHasForecastOverride(group));
            const hasSavedEnterpriseSettings = settings.voltage !== 12 || settings.efficiency !== 85;
            const calculatedVoltage = finiteNumber(data.calculatedData.voltage);
            const calculatedEfficiency = finiteNumber(data.calculatedData.efficiency);
            const hasValidCalculatedSettings = calculatedVoltage !== null && calculatedEfficiency !== null
                && decimalInputMatchesNumber(data.calculatedData.voltage, calculatedVoltage)
                && decimalInputMatchesNumber(data.calculatedData.efficiency, calculatedEfficiency)
                && [12, 24, 48].includes(calculatedVoltage)
                && calculatedEfficiency >= 50 && calculatedEfficiency <= 100;
            const hasBasicCalculatedSettings = decimalInputMatchesNumber(data.calculatedData.voltage, 12)
                && decimalInputMatchesNumber(data.calculatedData.efficiency, 85);
            const hasEnterpriseCalculatedSettings = hasValidCalculatedSettings
                && (calculatedVoltage !== 12 || calculatedEfficiency !== 85);
            if (hasEnterpriseMarkers) mode = 'enterprise';
            else if (hasSavedEnterpriseSettings && hasBasicCalculatedSettings) mode = 'basic';
            else if (hasSavedEnterpriseSettings || hasEnterpriseCalculatedSettings) mode = 'enterprise';
            else mode = 'basic';
            if (mode === 'enterprise' && !hasSavedEnterpriseSettings && hasEnterpriseCalculatedSettings) {
                settings.voltage = calculatedVoltage;
                settings.efficiency = calculatedEfficiency;
            }
        }
        if (runtimeSource === 'manufacturer' && mode !== 'enterprise') {
            throw invalidImport('ต้องใช้โหมด Enterprise กับกราฟ Runtime ของผู้ผลิต');
        }
        if (groups.some(group => group.runtimeSource === 'manufacturer') && mode !== 'enterprise') {
            throw invalidImport('ต้องใช้โหมด Enterprise กับกราฟ Runtime ของผู้ผลิต');
        }
        const activeSettings = resolveActiveBatterySettings(mode, settings);
        if (breakdown.totalLoad > 0 && calculateBatteryAh(breakdown.totalLoad, settings.backupTime, activeSettings.voltage, activeSettings.efficiency) === null) {
            const belowResolution = isBelowAhResolution(breakdown.totalLoad, settings.backupTime, activeSettings.voltage, activeSettings.efficiency);
            const beyondOutputRange = isAhRequirementBeyondOutputRange(breakdown.totalLoad, settings.backupTime, activeSettings.voltage, activeSettings.efficiency);
            throw invalidImport(belowResolution
                ? 'ค่าความจุที่ต้องการต่ำกว่า 0.000001 Ah ซึ่งเป็นความละเอียดขั้นต่ำที่รองรับ'
                : beyondOutputRange
                    ? 'ค่าความจุ Ah เกินขอบเขตตัวเลขที่แอปรองรับ'
                    : 'ค่าตั้งค่าแบตเตอรี่ทำให้คำนวณ Ah ไม่ได้');
        }
        const grouped = groups.length
            ? calculateGroupedLoadBreakdown(devices, groups, rawForecastValue, forecastUnit)
            : null;
        if (runtimeSource === 'manufacturer' && breakdown.totalLoad > 0 && !groups.length
            && calculateRuntimeFromCurve(runtimeCurve.points, breakdown.totalLoad) === null) {
            throw invalidImport('โหลดอยู่นอกช่วงกราฟ Runtime ของผู้ผลิต');
        }
        if (groups.length) {
            for (const group of groups) {
                const groupBreakdown = grouped.groups.find(item => item.id === group.id);
                const groupLoad = groupBreakdown ? groupBreakdown.totalLoad : 0;
                const groupSource = mode === 'basic' ? 'formula'
                    : group.runtimeSource === 'manufacturer' ? 'manufacturer'
                    : group.runtimeSource === 'formula' ? 'formula'
                        : runtimeSource;
                const groupVoltage = mode === 'basic' ? 12 : (group.voltage ?? activeSettings.voltage);
                const groupBackup = group.backupTime ?? settings.backupTime;
                if (groupLoad > 0 && calculateBatteryAh(groupLoad, groupBackup, groupVoltage, activeSettings.efficiency) === null) {
                    throw invalidImport('ค่าตั้งค่าแบตเตอรี่ของกลุ่มทำให้คำนวณ Ah ไม่ได้');
                }
                if (groupSource === 'manufacturer') {
                    const curve = group.runtimeCurve || (group.runtimeSource ? null : runtimeCurve);
                    if (!curve) throw invalidImport('ต้องแนบกราฟ Runtime ของผู้ผลิต');
                    if (groupLoad > 0 && calculateRuntimeFromCurve(curve.points, groupLoad) === null) {
                        throw invalidImport('โหลดของกลุ่มอยู่นอกช่วงกราฟ Runtime ของผู้ผลิต');
                    }
                } else if (group.runtimeBatteryAh !== undefined && group.runtimeBatteryAh !== null && groupLoad > 0
                    && calculateRuntimeMinutes(group.runtimeBatteryAh, groupVoltage, activeSettings.efficiency, groupLoad) === null) {
                    throw invalidImport('ค่าความจุแบตเตอรี่ทำให้คำนวณ Runtime ไม่ได้');
                }
            }
        }
        if (runtimeSource === 'formula' && settings.runtimeBatteryAh !== null && breakdown.totalLoad > 0
            && !groups.length
            && calculateRuntimeMinutes(settings.runtimeBatteryAh, activeSettings.voltage, activeSettings.efficiency, breakdown.totalLoad) === null) {
            throw invalidImport('ค่าความจุแบตเตอรี่ทำให้คำนวณ Runtime ไม่ได้');
        }
        return { devices, settings, forecast: { value: forecastNumber, unit: forecastUnit }, mode, runtimeSource, runtimeCurve, groups, siteName };
    }

    function buildExportData({ devices, calculatedData, settings, calculationSettings = settings, runtimeBatteryWasAutoFilled = false, mode = null, runtimeSource = 'formula', runtimeCurve = null, groups = [], siteName = '', exportDate = new Date() }) {
        const hasEnterpriseMarkers = runtimeSource === 'manufacturer'
            || (Array.isArray(groups) && groups.some(group => group && group.runtimeSource === 'manufacturer'))
            || finiteNumber(settings.voltage) !== 12 || finiteNumber(settings.efficiency) !== 85
            || devices.some(device => device.unit === 'VA' || device.plugs !== 1)
            || (calculatedData.forecastValue ?? 0) > 0;
        const exportMode = mode ?? (hasEnterpriseMarkers ? 'enterprise' : 'basic');
        const exportGroups = serializeExportGroups(groups).map(group => exportMode === 'basic'
            ? { ...group, runtimeSource: 'formula', runtimeCurve: null }
            : group);
        const hasGroups = exportGroups.length > 0;
        const exportRuntimeSource = exportMode === 'basic' || hasGroups ? 'formula' : runtimeSource;
        const exportSettings = runtimeBatteryWasAutoFilled
            ? { ...settings, runtimeBatteryAh: null }
            : settings;
        const activeCalculationSettings = runtimeBatteryWasAutoFilled
            ? { ...calculationSettings, runtimeBatteryAh: null }
            : calculationSettings;
        const activeBatterySettings = resolveActiveBatterySettings(exportMode, activeCalculationSettings);
        const rawForecastValue = calculatedData.forecastValue ?? 0;
        const forecastValue = canonicalNumericOrRaw(rawForecastValue);
        const forecastUnit = calculatedData.forecastUnit || '%';
        const breakdown = calculateLoadBreakdown(devices, forecastValue, forecastUnit);
        const rawBackupTime = activeCalculationSettings.backupTime;
        const rawVoltage = activeBatterySettings.voltage;
        const rawEfficiency = activeBatterySettings.efficiency;
        const activeBackupTime = canonicalNumericOrRaw(rawBackupTime);
        const activeVoltage = canonicalNumericOrRaw(rawVoltage);
        const activeEfficiency = canonicalNumericOrRaw(rawEfficiency);
        const normalizedRuntimeCurve = hasGroups
            ? null
            : normalizeRuntimeCurveData(runtimeCurve);
        const batteryAh = breakdown.valid && breakdown.totalLoad > 0
            ? calculateBatteryAh(breakdown.totalLoad, rawBackupTime, rawVoltage, rawEfficiency)
            : null;
        const runtimeCapacityAh = activeCalculationSettings.runtimeBatteryAh ?? exportSettings.runtimeBatteryAh ?? batteryAh;
        const runtime = breakdown.valid && breakdown.totalLoad > 0
            ? exportRuntimeSource === 'manufacturer'
                ? normalizedRuntimeCurve ? calculateRuntimeFromCurve(normalizedRuntimeCurve.points, breakdown.totalLoad) : null
                : calculateRuntimeMinutes(runtimeCapacityAh, rawVoltage, rawEfficiency, breakdown.totalLoad)
            : null;
        const exportCalculatedData = {
            ...calculatedData,
            deviceLoad: breakdown.valid ? breakdown.deviceLoad : 0,
            totalLoad: breakdown.valid ? breakdown.totalLoad : 0,
            totalPlugs: breakdown.valid ? breakdown.totalPlugs : 0,
            forecastValue,
            forecastUnit,
            forecastWatt: breakdown.valid ? breakdown.forecastWatt : 0,
            batteryAh,
            backupTime: activeBackupTime,
            voltage: activeVoltage,
            efficiency: activeEfficiency,
            runtime,
        };
        const serializedSettings = { ...exportSettings };
        for (const key of ['backupTime', 'voltage', 'efficiency', 'runtimeBatteryAh']) {
            if (serializedSettings[key] !== undefined && serializedSettings[key] !== null) {
                serializedSettings[key] = canonicalNumericOrRaw(serializedSettings[key]);
            }
        }
        const normalizedSiteName = typeof siteName === 'string' ? siteName.trim() : '';
        const hasOverrides = exportGroups.some(groupHasSettingOverrides);
        const exported = {
            version: (normalizedSiteName || hasOverrides) ? '1.9' : hasGroups ? '1.8' : devices.some(device => device.plugGroups !== undefined) ? '1.7' : '1.6',
            appName: 'UPS Picker', exportDate: exportDate.toISOString(),
            mode: exportMode, runtimeSource: exportRuntimeSource,
            devices: devices.map(device => {
                const serialized = {
                    ...device,
                    quantity: canonicalNumericOrRaw(device.quantity === undefined ? 1 : device.quantity),
                };
                if (hasGroups) {
                    if (typeof device.groupId === 'string' && device.groupId.trim()) serialized.groupId = device.groupId.trim();
                } else {
                    delete serialized.groupId;
                }
                return serialized;
            }),
            calculatedData: exportCalculatedData,
            forecast: { value: forecastValue, unit: forecastUnit, watt: exportCalculatedData.forecastWatt },
            settings: serializedSettings,
            runtimeCurve: normalizedRuntimeCurve,
        };
        if (hasGroups) exported.groups = exportGroups;
        if (normalizedSiteName) exported.siteName = normalizedSiteName;
        return exported;
    }

    function splitPastedRow(line) {
        if (line.includes('\t')) return line.split('\t').map(cell => cell.trim());
        if (!line.includes(',')) return [line.trim()];
        const cells = [];
        let current = '';
        let quoted = false;
        for (let index = 0; index < line.length; index++) {
            const character = line[index];
            if (character === '"') {
                if (quoted && line[index + 1] === '"') {
                    current += '"';
                    index++;
                } else {
                    quoted = !quoted;
                }
                continue;
            }
            if (character === ',' && !quoted) {
                cells.push(current.trim());
                current = '';
                continue;
            }
            current += character;
        }
        cells.push(current.trim());
        return cells;
    }

    function pastedRowLooksAmbiguous(line, cells) {
        if (line.includes('\t') || line.includes('"')) return false;
        return cells.length === 2 && /\d$/.test(cells[0]) && /^\d{3}$/.test(cells[1]);
    }

    function looksLikePasteHeader(cells) {
        const joined = cells.join(' ').toLowerCase();
        return /ชื่อ|อุปกรณ์|name|load|กำลัง|quantity|จำนวน|หน่วย|unit|plug|ปลั๊ก|กลุ่ม|group/.test(joined)
            && cells.every(cell => finiteNumber(cell) === null);
    }

    function parsePastedDevices(text, options = {}) {
        const groups = Array.isArray(options.groups) ? options.groups : [];
        const existingCount = Number.isSafeInteger(options.existingCount) ? options.existingCount : 0;
        const defaultGroupId = typeof options.defaultGroupId === 'string' ? options.defaultGroupId : '';
        const mode = options.mode === 'enterprise' ? 'enterprise' : 'basic';
        const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
        const accepted = [];
        const rejected = [];
        if (!lines.length) {
            return { accepted, rejected: [{ row: 0, message: 'ไม่มีแถวให้วาง' }] };
        }
        let start = 0;
        const firstCells = splitPastedRow(lines[0]);
        if (looksLikePasteHeader(firstCells)) start = 1;
        for (let index = start; index < lines.length; index++) {
            const rowNumber = index + 1;
            const cells = splitPastedRow(lines[index]);
            if (pastedRowLooksAmbiguous(lines[index], cells)) {
                rejected.push({ row: rowNumber, message: 'แถวนี้มีจุลภาคที่อ่านได้หลายแบบ กรุณาใช้แท็บหรือใส่เครื่องหมายคำพูด' });
                continue;
            }
            if (existingCount + accepted.length >= MAX_DEVICES) {
                rejected.push({ row: rowNumber, message: `เพิ่มได้สูงสุด ${MAX_DEVICES} รายการ` });
                continue;
            }
            let name = '';
            let quantity = '1';
            let load = '';
            let unit = 'W';
            let plugs = '1';
            let groupName = '';
            if (cells.length === 1) {
                load = cells[0];
            } else if (cells.length === 2) {
                name = cells[0];
                load = cells[1];
            } else if (cells.length === 3) {
                name = cells[0];
                quantity = cells[1];
                load = cells[2];
            } else if (cells.length === 4) {
                name = cells[0];
                quantity = cells[1];
                load = cells[2];
                unit = cells[3] || 'W';
            } else {
                name = cells[0];
                quantity = cells[1];
                load = cells[2];
                unit = cells[3] || 'W';
                plugs = cells[4] || '1';
                groupName = cells[5] || '';
            }
            unit = String(unit || 'W').trim().toUpperCase();
            if (mode !== 'enterprise' && unit === 'VA') {
                rejected.push({ row: rowNumber, message: 'โหมดพื้นฐานรับเฉพาะหน่วย W' });
                continue;
            }
            if (name.length > MAX_DEVICE_NAME_LENGTH) {
                rejected.push({ row: rowNumber, message: `ชื่ออุปกรณ์ยาวเกิน ${MAX_DEVICE_NAME_LENGTH} ตัวอักษร` });
                continue;
            }
            const candidate = { name, load, unit: unit || 'W', quantity, plugs };
            const breakdown = calculateLoadBreakdown([candidate], 0, '%');
            if (!breakdown.valid || !breakdown.devices.length) {
                rejected.push({ row: rowNumber, message: 'จำนวน กำลังไฟ หน่วย หรือจำนวนปลั๊กไม่ถูกต้อง' });
                continue;
            }
            const device = { ...breakdown.devices[0] };
            if (groups.length) {
                let groupId = defaultGroupId;
                if (groupName) {
                    const match = groups.find(group => group.name === groupName);
                    if (!match) {
                        rejected.push({ row: rowNumber, message: `ไม่พบกลุ่ม "${groupName}"` });
                        continue;
                    }
                    groupId = match.id;
                }
                if (!groupId || !groups.some(group => group.id === groupId)) {
                    rejected.push({ row: rowNumber, message: 'ต้องระบุกลุ่มที่มีอยู่' });
                    continue;
                }
                device.groupId = groupId;
            }
            accepted.push(device);
        }
        return { accepted, rejected };
    }

    function parseDraftJson(text) {
        if (typeof text !== 'string' || !text) return null;
        try {
            const data = JSON.parse(text);
            if (!data || typeof data !== 'object' || Array.isArray(data) || data.kind !== 'ups-picker-draft') return null;
            if (data.groups !== undefined && (!Array.isArray(data.groups) || data.groups.some(group => !group || typeof group !== 'object' || Array.isArray(group) || typeof group.id !== 'string' || typeof group.name !== 'string'))) {
                return null;
            }
            if (data.devices !== undefined && !Array.isArray(data.devices)) return null;
            if (Array.isArray(data.groups) && data.groups.some(group => group.runtimeCurve && (!Array.isArray(group.runtimeCurve.points) || group.runtimeCurve.points.length === 0))) {
                return null;
            }
            return data;
        } catch (_) {
            return null;
        }
    }

    return { calculateLoadBreakdown, calculateGroupedLoadBreakdown, calculateGroupUpsSizing, normalizeDeviceGroups, normalizePlugGroups, calculateBatteryAh, resolveActiveBatterySettings, isBelowAhResolution, isAhRequirementBeyondOutputRange, calculateRuntimeMinutes, buildRuntimeCurve, parseRuntimeCurveCsv, calculateRuntimeFromCurve, buildManufacturerRuntimeCurve, runtimeCurveImportFailureMessage, normalizeRuntimeCurveData, runtimeCurveMetadataMatches, recommendUpsVA, planOutlets, escapeHtml, parseImportJson, normalizeImportData, buildExportData, parsePastedDevices, parseDraftJson, normalizeSiteName, groupHasForecastOverride, MAX_DEVICES, MAX_DEVICE_NAME_LENGTH, MAX_IMPORT_FILE_BYTES, MAX_PLUG_GROUPS, MAX_GROUPS, MAX_GROUP_NAME_LENGTH, MAX_GROUP_ID_LENGTH, MAX_SITE_NAME_LENGTH, DRAFT_STORAGE_KEY };
}));
