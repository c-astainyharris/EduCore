"use strict";
var __assign = (this && this.__assign) || function () {
    __assign = Object.assign || function(t) {
        for (var s, i = 1, n = arguments.length; i < n; i++) {
            s = arguments[i];
            for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
                t[p] = s[p];
        }
        return t;
    };
    return __assign.apply(this, arguments);
};
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
Object.defineProperty(exports, "__esModule", { value: true });
// Provider adapters against a fake network: the requests they make and how they read answers.
// No real message is sent. Phone numbers here are test numbers.
var vitest_1 = require("vitest");
var index_js_1 = require("../src/index.js");
var log = { info: function () { return undefined; }, warn: function () { return undefined; } };
function fakeFetch(answers) {
    var _this = this;
    var calls = [];
    var f = (function (url, init) { return __awaiter(_this, void 0, void 0, function () {
        var a;
        var _a;
        return __generator(this, function (_b) {
            calls.push({ url: url, init: init });
            a = answers.shift();
            if (!a)
                throw new Error("no answer left");
            return [2 /*return*/, new Response(a.body === undefined ? null : JSON.stringify(a.body), {
                    status: a.status,
                    headers: __assign({ "Content-Type": "application/json" }, ((_a = a.headers) !== null && _a !== void 0 ? _a : {})),
                })];
        });
    }); });
    return { f: f, calls: calls };
}
var ORANGE = { clientId: "id", clientSecret: "secret", senderNumber: "231770000000" };
var tokenOk = { status: 200, body: { token_type: "Bearer", access_token: "tok-1", expires_in: "3600" } };
var sentOk = {
    status: 201,
    body: {
        outboundSMSMessageRequest: {
            resourceURL: "https://api.orange.com/smsmessaging/v1/outbound/tel%3A%2B231770000000/requests/9f4c1a2e-0b1c-4d5e-8f90-123456789abc",
        },
    },
};
(0, vitest_1.describe)("SMS rules", function () {
    (0, vitest_1.it)("no SMS between 20:00 and 07:00 (COM-06)", function () {
        var _a, _b;
        (0, vitest_1.expect)((0, index_js_1.nextSendTime)(new Date("2026-12-14T08:00:00Z"))).toBeNull();
        (0, vitest_1.expect)((_a = (0, index_js_1.nextSendTime)(new Date("2026-12-14T21:30:00Z"))) === null || _a === void 0 ? void 0 : _a.toISOString()).toBe("2026-12-15T07:00:00.000Z");
        (0, vitest_1.expect)((_b = (0, index_js_1.nextSendTime)(new Date("2026-12-15T05:00:00Z"))) === null || _b === void 0 ? void 0 : _b.toISOString()).toBe("2026-12-15T07:00:00.000Z");
    });
    (0, vitest_1.it)("counts message parts (COM-04)", function () {
        (0, vitest_1.expect)((0, index_js_1.smsParts)("a".repeat(160))).toBe(1);
        (0, vitest_1.expect)((0, index_js_1.smsParts)("a".repeat(161))).toBe(2);
        (0, vitest_1.expect)((0, index_js_1.smsParts)("a".repeat(459))).toBe(3);
    });
    (0, vitest_1.it)("tries again after 1, 5 and 30 minutes, then stops (COM-02)", function () {
        var _a, _b, _c;
        var now = new Date("2026-12-14T10:00:00Z");
        (0, vitest_1.expect)((_a = (0, index_js_1.retryAt)(1, now)) === null || _a === void 0 ? void 0 : _a.toISOString()).toBe("2026-12-14T10:01:00.000Z");
        (0, vitest_1.expect)((_b = (0, index_js_1.retryAt)(2, now)) === null || _b === void 0 ? void 0 : _b.toISOString()).toBe("2026-12-14T10:05:00.000Z");
        (0, vitest_1.expect)((_c = (0, index_js_1.retryAt)(3, now)) === null || _c === void 0 ? void 0 : _c.toISOString()).toBe("2026-12-14T10:30:00.000Z");
        (0, vitest_1.expect)((0, index_js_1.retryAt)(4, now)).toBeNull();
    });
});
(0, vitest_1.describe)("Orange Liberia", function () {
    (0, vitest_1.it)("gets a token, sends to the right address and keeps Orange's message id", function () { return __awaiter(void 0, void 0, void 0, function () {
        var _a, f, calls, p, r;
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0:
                    _a = fakeFetch([tokenOk, sentOk]), f = _a.f, calls = _a.calls;
                    p = new index_js_1.OrangeSmsProvider(__assign(__assign({}, ORANGE), { senderName: "SHA School" }), f);
                    return [4 /*yield*/, p.send("+231770000011", "Peter was absent today.", "ref-1")];
                case 1:
                    r = _b.sent();
                    (0, vitest_1.expect)(r.providerId).toBe("9f4c1a2e-0b1c-4d5e-8f90-123456789abc");
                    (0, vitest_1.expect)(calls[0].url).toBe("https://api.orange.com/oauth/v3/token");
                    (0, vitest_1.expect)(calls[0].init.headers.Authorization).toBe("Basic ".concat(Buffer.from("id:secret").toString("base64")));
                    (0, vitest_1.expect)(calls[0].init.body).toBe("grant_type=client_credentials");
                    (0, vitest_1.expect)(calls[1].url).toBe("https://api.orange.com/smsmessaging/v1/outbound/tel%3A%2B231770000000/requests");
                    (0, vitest_1.expect)(JSON.parse(String(calls[1].init.body))).toEqual({
                        outboundSMSMessageRequest: {
                            address: "tel:+231770000011",
                            senderAddress: "tel:+231770000000",
                            senderName: "SHA School",
                            outboundSMSTextMessage: { message: "Peter was absent today." },
                        },
                    });
                    return [2 /*return*/];
            }
        });
    }); });
    (0, vitest_1.it)("reuses the token, and gets a new one when Orange says it has expired", function () { return __awaiter(void 0, void 0, void 0, function () {
        var _a, f, calls, p;
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0:
                    _a = fakeFetch([
                        tokenOk,
                        sentOk,
                        { status: 401 },
                        __assign(__assign({}, tokenOk), { body: { access_token: "tok-2", expires_in: 3600 } }),
                        sentOk,
                    ]), f = _a.f, calls = _a.calls;
                    p = new index_js_1.OrangeSmsProvider(ORANGE, f);
                    return [4 /*yield*/, p.send("+231770000011", "a", "r1")];
                case 1:
                    _b.sent();
                    return [4 /*yield*/, p.send("+231770000011", "b", "r2")];
                case 2:
                    _b.sent();
                    (0, vitest_1.expect)(calls.map(function (c) { return c.url.includes("/oauth/"); })).toEqual([true, false, false, true, false]);
                    (0, vitest_1.expect)(calls[4].init.headers.Authorization).toBe("Bearer tok-2");
                    return [2 /*return*/];
            }
        });
    }); });
    (0, vitest_1.it)("a refused message is permanent; a busy or broken service is tried again", function () { return __awaiter(void 0, void 0, void 0, function () {
        var bad, e1, busy, e2, down, e3;
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0:
                    bad = fakeFetch([
                        tokenOk,
                        { status: 400, body: { requestError: { serviceException: { messageId: "SVC0004" } } } },
                    ]);
                    return [4 /*yield*/, new index_js_1.OrangeSmsProvider(ORANGE, bad.f)
                            .send("+231770000011", "a", "r")
                            .catch(function (e) { return e; })];
                case 1:
                    e1 = _a.sent();
                    (0, vitest_1.expect)(e1).toBeInstanceOf(index_js_1.SmsSendError);
                    (0, vitest_1.expect)(e1.permanent).toBe(true);
                    (0, vitest_1.expect)(e1.message).toBe("orange HTTP 400 code SVC0004");
                    busy = fakeFetch([tokenOk, { status: 503 }]);
                    return [4 /*yield*/, new index_js_1.OrangeSmsProvider(ORANGE, busy.f)
                            .send("+231770000011", "a", "r")
                            .catch(function (e) { return e; })];
                case 2:
                    e2 = _a.sent();
                    (0, vitest_1.expect)(e2.permanent).toBe(false);
                    down = (function () { return __awaiter(void 0, void 0, void 0, function () {
                        return __generator(this, function (_a) {
                            throw new TypeError("fetch failed");
                        });
                    }); });
                    return [4 /*yield*/, new index_js_1.OrangeSmsProvider(ORANGE, down)
                            .send("+231770000011", "a", "r")
                            .catch(function (e) { return e; })];
                case 3:
                    e3 = _a.sent();
                    (0, vitest_1.expect)(e3.permanent).toBe(false);
                    (0, vitest_1.expect)(String(e3.message)).not.toContain("231770000011");
                    return [2 /*return*/];
            }
        });
    }); });
    (0, vitest_1.it)("reads delivery reports", function () {
        var _a, _b, _c;
        var report = function (status) { return ({
            deliveryInfoNotification: {
                callbackData: "9f4c1a2e",
                deliveryInfo: { address: "tel:+231770000011", deliveryStatus: status },
            },
        }); };
        (0, vitest_1.expect)((0, index_js_1.parseOrangeReport)(report("DeliveredToTerminal"))).toEqual({
            provider: "orange",
            providerId: "9f4c1a2e",
            outcome: "delivered",
            detail: "DeliveredToTerminal",
        });
        (0, vitest_1.expect)((_a = (0, index_js_1.parseOrangeReport)(report("DeliveryImpossible"))) === null || _a === void 0 ? void 0 : _a.outcome).toBe("failed");
        (0, vitest_1.expect)((_b = (0, index_js_1.parseOrangeReport)(report("DeliveredToNetwork"))) === null || _b === void 0 ? void 0 : _b.outcome).toBe("pending");
        (0, vitest_1.expect)((_c = (0, index_js_1.parseOrangeReport)(report("MessageWaiting"))) === null || _c === void 0 ? void 0 : _c.outcome).toBe("pending");
        (0, vitest_1.expect)((0, index_js_1.parseOrangeReport)({ hello: 1 })).toBeNull();
    });
});
(0, vitest_1.describe)("Twilio", function () {
    var SID = "AC" + "0".repeat(32);
    (0, vitest_1.it)("sends with the messaging service and asks for delivery reports", function () { return __awaiter(void 0, void 0, void 0, function () {
        var _a, f, calls, p, _b, form;
        return __generator(this, function (_c) {
            switch (_c.label) {
                case 0:
                    _a = fakeFetch([{ status: 201, body: { sid: "SM" + "a".repeat(32), status: "queued" } }]), f = _a.f, calls = _a.calls;
                    p = new index_js_1.TwilioSmsProvider({
                        accountSid: SID,
                        authToken: "tok",
                        messagingServiceSid: "MG1",
                        statusCallbackUrl: "https://api.example.test/api/v1/webhooks/sms/twilio",
                    }, f);
                    _b = vitest_1.expect;
                    return [4 /*yield*/, p.send("+231880000050", "Hello", "r")];
                case 1:
                    _b.apply(void 0, [(_c.sent()).providerId]).toBe("SM" + "a".repeat(32));
                    (0, vitest_1.expect)(calls[0].url).toBe("https://api.twilio.com/2010-04-01/Accounts/".concat(SID, "/Messages.json"));
                    form = new URLSearchParams(String(calls[0].init.body));
                    (0, vitest_1.expect)(Object.fromEntries(form)).toEqual({
                        To: "+231880000050",
                        Body: "Hello",
                        MessagingServiceSid: "MG1",
                        StatusCallback: "https://api.example.test/api/v1/webhooks/sms/twilio",
                    });
                    return [2 /*return*/];
            }
        });
    }); });
    (0, vitest_1.it)("an invalid number is permanent; too many requests is tried again", function () { return __awaiter(void 0, void 0, void 0, function () {
        var p, _a, _b;
        return __generator(this, function (_c) {
            switch (_c.label) {
                case 0:
                    p = function (status) {
                        return new index_js_1.TwilioSmsProvider({ accountSid: SID, authToken: "t", from: "EduCore" }, fakeFetch([{ status: status, body: { code: 21211 } }]).f);
                    };
                    _a = vitest_1.expect;
                    return [4 /*yield*/, p(400)
                            .send("+1", "a", "r")
                            .catch(function (e) { return e; })];
                case 1:
                    _a.apply(void 0, [(_c.sent()).permanent]).toBe(true);
                    _b = vitest_1.expect;
                    return [4 /*yield*/, p(429)
                            .send("+1", "a", "r")
                            .catch(function (e) { return e; })];
                case 2:
                    _b.apply(void 0, [(_c.sent()).permanent]).toBe(false);
                    return [2 /*return*/];
            }
        });
    }); });
    (0, vitest_1.it)("checks the signature of a delivery report", function () {
        // Worked example from Twilio's documentation on validating requests (twilio.com/docs/usage/security).
        var url = "https://example.com/myapp.php?foo=1&bar=2";
        var params = {
            CallSid: "CA1234567890ABCDE",
            Caller: "+14158675310",
            Digits: "1234",
            From: "+14158675310",
            To: "+18005551212",
        };
        (0, vitest_1.expect)((0, index_js_1.twilioSignature)("12345", url, params)).toBe("L/OH5YylLD5NRKLltdqwSvS0BnU=");
        (0, vitest_1.expect)((0, index_js_1.verifyTwilioSignature)("12345", url, params, "L/OH5YylLD5NRKLltdqwSvS0BnU=")).toBe(true);
        (0, vitest_1.expect)((0, index_js_1.verifyTwilioSignature)("12345", url, __assign(__assign({}, params), { Digits: "9999" }), "L/OH5YylLD5NRKLltdqwSvS0BnU=")).toBe(false);
        (0, vitest_1.expect)((0, index_js_1.verifyTwilioSignature)("12345", url, params, undefined)).toBe(false);
    });
    (0, vitest_1.it)("reads status callbacks", function () {
        var _a, _b;
        var id = "SM" + "b".repeat(32);
        (0, vitest_1.expect)((_a = (0, index_js_1.parseTwilioReport)({ MessageSid: id, MessageStatus: "delivered" })) === null || _a === void 0 ? void 0 : _a.outcome).toBe("delivered");
        (0, vitest_1.expect)((0, index_js_1.parseTwilioReport)({ MessageSid: id, MessageStatus: "undelivered", ErrorCode: "30003" })).toEqual({
            provider: "twilio",
            providerId: id,
            outcome: "failed",
            detail: "undelivered 30003",
        });
        (0, vitest_1.expect)((_b = (0, index_js_1.parseTwilioReport)({ MessageSid: id, MessageStatus: "sent" })) === null || _b === void 0 ? void 0 : _b.outcome).toBe("pending");
        (0, vitest_1.expect)((0, index_js_1.parseTwilioReport)({ MessageSid: "nope", MessageStatus: "sent" })).toBeNull();
    });
});
(0, vitest_1.describe)("choosing providers", function () {
    (0, vitest_1.it)("falls back to the second provider when the first cannot take the message", function () { return __awaiter(void 0, void 0, void 0, function () {
        var broken, ok, p, _a;
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0:
                    broken = {
                        name: "orange",
                        send: function () { return __awaiter(void 0, void 0, void 0, function () {
                            return __generator(this, function (_a) {
                                throw new index_js_1.SmsSendError("orange HTTP 503", false);
                            });
                        }); },
                    };
                    ok = { name: "twilio", send: function () { return __awaiter(void 0, void 0, void 0, function () { return __generator(this, function (_a) {
                            return [2 /*return*/, ({ providerId: "SMx" })];
                        }); }); } };
                    p = new index_js_1.FallbackSmsProvider(broken, ok, log);
                    _a = vitest_1.expect;
                    return [4 /*yield*/, p.send("+231770000011", "a", "r")];
                case 1:
                    _a.apply(void 0, [_b.sent()]).toEqual({ providerId: "SMx", provider: "twilio" });
                    return [2 /*return*/];
            }
        });
    }); });
    (0, vitest_1.it)("builds from settings and refuses missing keys", function () {
        (0, vitest_1.expect)((0, index_js_1.createSmsProvider)({}, log).name).toBe("console");
        (0, vitest_1.expect)(function () { return (0, index_js_1.createSmsProvider)({ SMS_PROVIDER: "orange" }, log); }).toThrow("ORANGE_CLIENT_ID is needed");
        (0, vitest_1.expect)(function () { return (0, index_js_1.createSmsProvider)({ SMS_PROVIDER: "carrier-pigeon" }, log); }).toThrow("not known");
        var both = (0, index_js_1.createSmsProvider)({
            SMS_PROVIDER: "orange",
            SMS_FALLBACK_PROVIDER: "twilio",
            ORANGE_CLIENT_ID: "i",
            ORANGE_CLIENT_SECRET: "s",
            ORANGE_SENDER_NUMBER: "231770000000",
            TWILIO_ACCOUNT_SID: "AC1",
            TWILIO_AUTH_TOKEN: "t",
            TWILIO_FROM: "EduCore",
        }, log);
        (0, vitest_1.expect)(both).toBeInstanceOf(index_js_1.FallbackSmsProvider);
    });
});
