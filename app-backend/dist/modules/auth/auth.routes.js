"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/// src/modules/auth/auth.routes.ts
const express_1 = require("express");
const auth_controller_1 = require("./auth.controller");
const router = (0, express_1.Router)();
router.post("/register", auth_controller_1.AuthController.register);
exports.default = router;
