"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CatalogReaderAdapter = void 0;
class CatalogReaderAdapter {
    constructor(catalogReader) {
        this.catalogReader = catalogReader;
    }
    async getBookableService(serviceId, professionalProfileId, tenantId, tx) {
        return this.catalogReader.getBookableService(serviceId, professionalProfileId, tenantId, tx);
    }
}
exports.CatalogReaderAdapter = CatalogReaderAdapter;
