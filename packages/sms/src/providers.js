"use strict";
var __extends = (this && this.__extends) || (function () {
    var extendStatics = function (d, b) {
        extendStatics = Object.setPrototypeOf ||
            ({ __proto__: [] } instanceof Array && function (d, b) { d.__proto__ = b; }) ||
            function (d, b) { for (var p in b) if (Object.prototype.hasOwnProperty.call(b, p)) d[p] = b[p]; };
        return extendStatics(d, b);
    };
    return function (d, b) {
        if (typeof b !== "function" && b !== null)
            throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
        extendStatics(d, b);
        function __() { this.constructor = d; }
        d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
    };
})();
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
exports.FallbackSmsProvider = exports.TwilioSmsProvider = exports.OrangeSmsProvider = exports.ConsoleSmsProvider = exports.SmsSendError = void 0;
exports.parseOrangeReport = parseOrangeReport;
exports.twilioSignature = twilioSignature;
exports.verifyTwilioSignature = verifyTwilioSignature;
exports.parseTwilioReport = parseTwilioReport;
exports.createSmsProvider = createSmsProvider;
// SMS provider adapters (spec 13.1; D27, D66). Each provider sends one message and reads its own
// delivery reports. Logs and errors never contain phone numbers or message text.
//
// - console: development only; records the message in the log and sends nothing.
// - orange: Orange Liberia's SMS API (developer.orange.com, "SMS Liberia"). OAuth client
//   credentials; delivery reports go to a callback URL registered with Orange. Orange does not
//   sign its reports, so the callback URL carries a secret token.
// - twilio: Twilio's Messages API. Each message carries its own status callback URL, and every
//   report is signed with the account's auth token (X-Twilio-Signature).
var node_crypto_1 = require("node:crypto");
var rules_js_1 = require("./rules.js");
/** A provider error. `permanent` means trying again will not help (bad number, refused text). */
var SmsSendError = /** @class */ (function (_super) {
    __extends(SmsSendError, _super);
    function SmsSendError(message, permanent) {
        var _this = _super.call(this, message) || this;
        _this.permanent = permanent;
        return _this;
    }
    return SmsSendError;
}(Error));
exports.SmsSendError = SmsSendError;
// ------------------------------------------------------------------ console
var ConsoleSmsProvider = /** @class */ (function () {
    function ConsoleSmsProvider(log) {
        this.log = log;
        this.name = "console";
    }
    ConsoleSmsProvider.prototype.send = function (_to, text, ref) {
        return __awaiter(this, void 0, void 0, function () {
            return __generator(this, function (_a) {
                this.log.info({ ref: ref, parts: (0, rules_js_1.smsParts)(text) }, "SMS (console provider, not sent)");
                return [2 /*return*/, { providerId: "console-".concat(ref) }];
            });
        });
    };
    return ConsoleSmsProvider;
}());
exports.ConsoleSmsProvider = ConsoleSmsProvider;
/** HTTP status → error. 4xx other than 408 and 429 will fail again; the rest may pass later. */
function httpError(provider, status, code) {
    var permanent = status >= 400 && status < 500 && status !== 408 && status !== 429;
    return new SmsSendError("".concat(provider, " HTTP ").concat(status).concat(code !== undefined ? " code ".concat(code) : ""), permanent);
}
function call(f, provider, url, init) {
    return __awaiter(this, void 0, void 0, function () {
        var e_1;
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0:
                    _a.trys.push([0, 2, , 3]);
                    return [4 /*yield*/, f(url, __assign(__assign({}, init), { signal: AbortSignal.timeout(15000) }))];
                case 1: return [2 /*return*/, _a.sent()];
                case 2:
                    e_1 = _a.sent();
                    throw new SmsSendError("".concat(provider, " network error: ").concat(e_1.name), false);
                case 3: return [2 /*return*/];
            }
        });
    });
}
var OrangeSmsProvider = /** @class */ (function () {
    function OrangeSmsProvider(cfg, f, now) {
        if (f === void 0) { f = fetch; }
        if (now === void 0) { now = Date.now; }
        var _a;
        this.cfg = cfg;
        this.f = f;
        this.now = now;
        this.name = "orange";
        this.token = null;
        this.base = ((_a = cfg.baseUrl) !== null && _a !== void 0 ? _a : "https://api.orange.com").replace(/\/$/, "");
        if (!/^\d{8,15}$/.test(cfg.senderNumber))
            throw new Error("ORANGE_SENDER_NUMBER: digits only, with 231");
    }
    OrangeSmsProvider.prototype.accessToken = function () {
        return __awaiter(this, arguments, void 0, function (fresh) {
            var basic, res, j, life;
            var _a;
            if (fresh === void 0) { fresh = false; }
            return __generator(this, function (_b) {
                switch (_b.label) {
                    case 0:
                        if (!fresh && this.token && this.token.until > this.now())
                            return [2 /*return*/, this.token.value];
                        basic = Buffer.from("".concat(this.cfg.clientId, ":").concat(this.cfg.clientSecret)).toString("base64");
                        return [4 /*yield*/, call(this.f, "orange", "".concat(this.base, "/oauth/v3/token"), {
                                method: "POST",
                                headers: {
                                    Authorization: "Basic ".concat(basic),
                                    "Content-Type": "application/x-www-form-urlencoded",
                                    Accept: "application/json",
                                },
                                body: "grant_type=client_credentials",
                            })];
                    case 1:
                        res = _b.sent();
                        if (!res.ok) {
                            // A wrong client id or secret is a set-up problem: keep the message queued for the retry.
                            throw new SmsSendError("orange token HTTP ".concat(res.status), false);
                        }
                        return [4 /*yield*/, res.json()];
                    case 2:
                        j = (_b.sent());
                        if (!j.access_token)
                            throw new SmsSendError("orange token missing", false);
                        life = Number((_a = j.expires_in) !== null && _a !== void 0 ? _a : 3600);
                        this.token = { value: j.access_token, until: this.now() + Math.max(60, life - 60) * 1000 };
                        return [2 /*return*/, this.token.value];
                }
            });
        });
    };
    OrangeSmsProvider.prototype.send = function (to, text, _ref) {
        return __awaiter(this, void 0, void 0, function () {
            var sender, url, body, post, res, _a, _b, code, j_1, _c, j, ref, providerId;
            var _this = this;
            var _d, _e, _f, _g, _h, _j, _k, _l;
            return __generator(this, function (_m) {
                switch (_m.label) {
                    case 0:
                        sender = this.cfg.senderNumber;
                        url = "".concat(this.base, "/smsmessaging/v1/outbound/").concat(encodeURIComponent("tel:+".concat(sender)), "/requests");
                        body = JSON.stringify({
                            outboundSMSMessageRequest: __assign(__assign({ address: "tel:".concat(to), senderAddress: "tel:+".concat(sender) }, (this.cfg.senderName ? { senderName: this.cfg.senderName } : {})), { outboundSMSTextMessage: { message: text } }),
                        });
                        post = function (token) { return __awaiter(_this, void 0, void 0, function () {
                            return __generator(this, function (_a) {
                                return [2 /*return*/, call(this.f, "orange", url, {
                                        method: "POST",
                                        headers: {
                                            Authorization: "Bearer ".concat(token),
                                            "Content-Type": "application/json",
                                            Accept: "application/json",
                                        },
                                        body: body,
                                    })];
                            });
                        }); };
                        _a = post;
                        return [4 /*yield*/, this.accessToken()];
                    case 1: return [4 /*yield*/, _a.apply(void 0, [_m.sent()])];
                    case 2:
                        res = _m.sent();
                        if (!(res.status === 401)) return [3 /*break*/, 5];
                        _b = post;
                        return [4 /*yield*/, this.accessToken(true)];
                    case 3: return [4 /*yield*/, _b.apply(void 0, [_m.sent()])];
                    case 4:
                        res = _m.sent(); // token expired early
                        _m.label = 5;
                    case 5:
                        if (!!res.ok) return [3 /*break*/, 10];
                        code = void 0;
                        _m.label = 6;
                    case 6:
                        _m.trys.push([6, 8, , 9]);
                        return [4 /*yield*/, res.json()];
                    case 7:
                        j_1 = (_m.sent());
                        code = (_f = (_e = (_d = j_1.requestError) === null || _d === void 0 ? void 0 : _d.serviceException) === null || _e === void 0 ? void 0 : _e.messageId) !== null && _f !== void 0 ? _f : (_h = (_g = j_1.requestError) === null || _g === void 0 ? void 0 : _g.policyException) === null || _h === void 0 ? void 0 : _h.messageId;
                        return [3 /*break*/, 9];
                    case 8:
                        _c = _m.sent();
                        return [3 /*break*/, 9];
                    case 9: throw httpError("orange", res.status, code);
                    case 10: return [4 /*yield*/, res.json().catch(function () { return ({}); })];
                    case 11:
                        j = (_m.sent());
                        ref = (_l = (_k = (_j = j.outboundSMSMessageRequest) === null || _j === void 0 ? void 0 : _j.resourceURL) !== null && _k !== void 0 ? _k : res.headers.get("location")) !== null && _l !== void 0 ? _l : "";
                        providerId = ref.split("/").filter(Boolean).pop();
                        if (!providerId)
                            throw new SmsSendError("orange answer had no message id", false);
                        return [2 /*return*/, { providerId: providerId }];
                }
            });
        });
    };
    return OrangeSmsProvider;
}());
exports.OrangeSmsProvider = OrangeSmsProvider;
var ORANGE_STATES = {
    DeliveredToTerminal: "delivered",
    DeliveryImpossible: "failed",
    DeliveredToNetwork: "pending",
    MessageWaiting: "pending",
    DeliveryUncertain: "pending",
};
/** Orange's delivery report (JSON). `callbackData` holds the id Orange gave when sending. */
function parseOrangeReport(body) {
    var _a, _b;
    var n = body === null || body === void 0 ? void 0 : body.deliveryInfoNotification;
    var id = typeof (n === null || n === void 0 ? void 0 : n.callbackData) === "string" ? n.callbackData.trim() : "";
    var status = typeof ((_a = n === null || n === void 0 ? void 0 : n.deliveryInfo) === null || _a === void 0 ? void 0 : _a.deliveryStatus) === "string" ? n.deliveryInfo.deliveryStatus : "";
    if (!id || !status)
        return null;
    return {
        provider: "orange",
        providerId: id,
        outcome: (_b = ORANGE_STATES[status]) !== null && _b !== void 0 ? _b : "pending",
        detail: status.slice(0, 40),
    };
}
var TwilioSmsProvider = /** @class */ (function () {
    function TwilioSmsProvider(cfg, f) {
        if (f === void 0) { f = fetch; }
        var _a;
        this.cfg = cfg;
        this.f = f;
        this.name = "twilio";
        this.base = ((_a = cfg.baseUrl) !== null && _a !== void 0 ? _a : "https://api.twilio.com").replace(/\/$/, "");
        if (!cfg.messagingServiceSid && !cfg.from)
            throw new Error("Twilio needs TWILIO_MESSAGING_SERVICE_SID or TWILIO_FROM");
    }
    TwilioSmsProvider.prototype.send = function (to, text, _ref) {
        return __awaiter(this, void 0, void 0, function () {
            var form, basic, res, j;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        form = new URLSearchParams({ To: to, Body: text });
                        if (this.cfg.messagingServiceSid)
                            form.set("MessagingServiceSid", this.cfg.messagingServiceSid);
                        else
                            form.set("From", this.cfg.from);
                        if (this.cfg.statusCallbackUrl)
                            form.set("StatusCallback", this.cfg.statusCallbackUrl);
                        basic = Buffer.from("".concat(this.cfg.accountSid, ":").concat(this.cfg.authToken)).toString("base64");
                        return [4 /*yield*/, call(this.f, "twilio", "".concat(this.base, "/2010-04-01/Accounts/").concat(this.cfg.accountSid, "/Messages.json"), {
                                method: "POST",
                                headers: { Authorization: "Basic ".concat(basic), "Content-Type": "application/x-www-form-urlencoded" },
                                body: form.toString(),
                            })];
                    case 1:
                        res = _a.sent();
                        return [4 /*yield*/, res.json().catch(function () { return ({}); })];
                    case 2:
                        j = (_a.sent());
                        if (!res.ok)
                            throw httpError("twilio", res.status, j.code);
                        if (!j.sid)
                            throw new SmsSendError("twilio answer had no message id", false);
                        return [2 /*return*/, { providerId: j.sid }];
                }
            });
        });
    };
    return TwilioSmsProvider;
}());
exports.TwilioSmsProvider = TwilioSmsProvider;
/** Twilio's signature: HMAC-SHA1 over the full URL followed by each form field name and value, sorted by name. */
function twilioSignature(authToken, url, params) {
    var data = Object.keys(params)
        .sort()
        .reduce(function (acc, k) { return acc + k + params[k]; }, url);
    return (0, node_crypto_1.createHmac)("sha1", authToken).update(Buffer.from(data, "utf8")).digest("base64");
}
function verifyTwilioSignature(authToken, url, params, header) {
    if (!header)
        return false;
    var want = Buffer.from(twilioSignature(authToken, url, params));
    var got = Buffer.from(header);
    return want.length === got.length && (0, node_crypto_1.timingSafeEqual)(want, got);
}
var TWILIO_STATES = {
    delivered: "delivered",
    undelivered: "failed",
    failed: "failed",
};
/** Twilio's status callback (form fields). */
function parseTwilioReport(params) {
    var _a, _b, _c, _d, _e;
    var id = (_b = (_a = params.MessageSid) !== null && _a !== void 0 ? _a : params.SmsSid) !== null && _b !== void 0 ? _b : "";
    var status = (_d = (_c = params.MessageStatus) !== null && _c !== void 0 ? _c : params.SmsStatus) !== null && _d !== void 0 ? _d : "";
    if (!/^(SM|MM)[0-9a-f]{32}$/i.test(id) || !status)
        return null;
    var code = params.ErrorCode ? " ".concat(params.ErrorCode).slice(0, 12) : "";
    return {
        provider: "twilio",
        providerId: id,
        outcome: (_e = TWILIO_STATES[status]) !== null && _e !== void 0 ? _e : "pending",
        detail: "".concat(status).concat(code).slice(0, 40),
    };
}
// ------------------------------------------------------------------ fallback
/**
 * Tries the main provider; when it cannot take the message, tries the second one at once
 * (the runbook's provider failover, done for each message). The answer says which one took it.
 */
var FallbackSmsProvider = /** @class */ (function () {
    function FallbackSmsProvider(main, second, log) {
        this.main = main;
        this.second = second;
        this.log = log;
        this.name = main.name;
    }
    FallbackSmsProvider.prototype.send = function (to, text, ref) {
        return __awaiter(this, void 0, void 0, function () {
            var r, e_2, r;
            var _a, _b;
            return __generator(this, function (_c) {
                switch (_c.label) {
                    case 0:
                        _c.trys.push([0, 2, , 4]);
                        return [4 /*yield*/, this.main.send(to, text, ref)];
                    case 1:
                        r = _c.sent();
                        return [2 /*return*/, { providerId: r.providerId, provider: (_a = r.provider) !== null && _a !== void 0 ? _a : this.main.name }];
                    case 2:
                        e_2 = _c.sent();
                        this.log.warn({ ref: ref, provider: this.main.name, error: e_2.message }, "SMS main provider failed; trying the second");
                        return [4 /*yield*/, this.second.send(to, text, ref)];
                    case 3:
                        r = _c.sent();
                        return [2 /*return*/, { providerId: r.providerId, provider: (_b = r.provider) !== null && _b !== void 0 ? _b : this.second.name }];
                    case 4: return [2 /*return*/];
                }
            });
        });
    };
    return FallbackSmsProvider;
}());
exports.FallbackSmsProvider = FallbackSmsProvider;
function need(env, key) {
    var v = env[key];
    if (!v)
        throw new Error("".concat(key, " is needed for the chosen SMS provider."));
    return v;
}
function one(name, env, log, f) {
    if (name === "console")
        return new ConsoleSmsProvider(log);
    if (name === "orange")
        return new OrangeSmsProvider({
            clientId: need(env, "ORANGE_CLIENT_ID"),
            clientSecret: need(env, "ORANGE_CLIENT_SECRET"),
            senderNumber: need(env, "ORANGE_SENDER_NUMBER"),
            senderName: env.ORANGE_SENDER_NAME || undefined,
        }, f);
    if (name === "twilio")
        return new TwilioSmsProvider({
            accountSid: need(env, "TWILIO_ACCOUNT_SID"),
            authToken: need(env, "TWILIO_AUTH_TOKEN"),
            messagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID || undefined,
            from: env.TWILIO_FROM || undefined,
            statusCallbackUrl: env.PUBLIC_API_URL
                ? "".concat(env.PUBLIC_API_URL.replace(/\/$/, ""), "/api/v1/webhooks/sms/twilio")
                : undefined,
        }, f);
    throw new Error("SMS provider \"".concat(name, "\" is not known. Use console, orange or twilio."));
}
/** The provider the worker sends with, from SMS_PROVIDER and SMS_FALLBACK_PROVIDER. */
function createSmsProvider(env, log, f) {
    if (f === void 0) { f = fetch; }
    var main = one(env.SMS_PROVIDER || "console", env, log, f);
    var second = env.SMS_FALLBACK_PROVIDER;
    if (!second || second === main.name)
        return main;
    return new FallbackSmsProvider(main, one(second, env, log, f), log);
}
