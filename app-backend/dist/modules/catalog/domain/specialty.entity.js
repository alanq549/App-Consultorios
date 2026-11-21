"use strict";
/// ARCHIVO: src/modules/catalog/domain/specialty.entity.ts
/// Entidad de dominio que representa una Especialidad Médica global en el catálogo.
Object.defineProperty(exports, "__esModule", { value: true });
exports.Specialty = void 0;
class Specialty {
    constructor(props) {
        this.props = props;
    }
    static create(props) {
        const now = new Date();
        return new Specialty({
            id: props.id,
            name: props.name.trim(),
            description: props.description ?? null,
            isActive: props.isActive ?? true,
            createdAt: props.createdAt ?? now,
            updatedAt: props.updatedAt ?? now,
        });
    }
    get id() {
        return this.props.id;
    }
    get name() {
        return this.props.name;
    }
    get description() {
        return this.props.description;
    }
    get isActive() {
        return this.props.isActive;
    }
    get createdAt() {
        return this.props.createdAt;
    }
    get updatedAt() {
        return this.props.updatedAt;
    }
    deactivate() {
        this.props.isActive = false;
        this.props.updatedAt = new Date();
    }
    restore() {
        this.props.isActive = true;
        this.props.updatedAt = new Date();
    }
    update(data) {
        if (data.name !== undefined) {
            this.props.name = data.name.trim();
        }
        if (data.description !== undefined) {
            this.props.description = data.description;
        }
        if (data.isActive !== undefined) {
            this.props.isActive = data.isActive;
        }
        this.props.updatedAt = new Date();
    }
    toSnapshot() {
        return { ...this.props };
    }
}
exports.Specialty = Specialty;
