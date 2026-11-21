"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthController = void 0;
const auth_service_1 = require("./auth.service");
const auth_dto_1 = require("./auth.dto");
class AuthController {
    static async register(req, res, next) {
        try {
            const data = await auth_dto_1.RegisterDTO.parseAsync(req.body);
            const user = await auth_service_1.AuthService.register(data);
            const response = auth_dto_1.RegisterResponseDTO.parse(user);
            res.status(201).json(response);
        }
        catch (err) {
            next(err);
        }
    }
}
exports.AuthController = AuthController;
