"use strict";
/// ARCHIVO: src/modules/catalog/catalog.wiring.ts
/// Composition Root del contexto Catalog (Fase 5 - Misiones 1 y 2).
/// Conecta adaptadores de persistencia internos con los casos de uso e inyecta
/// las dependencias al controlador HTTP.
///
/// Todas las dependencias inter-módulo (Profiles, Notifications) son requeridas
/// en CatalogDependencies y provistas exclusivamente por el wiring de aplicación (app.wiring.ts).
Object.defineProperty(exports, "__esModule", { value: true });
exports.createCatalogCompositionRoot = createCatalogCompositionRoot;
const prisma_specialty_repository_1 = require("./infrastructure/prisma/prisma-specialty-repository");
const prisma_professional_specialty_repository_1 = require("./infrastructure/prisma/prisma-professional-specialty-repository");
const prisma_professional_public_specialty_query_1 = require("./infrastructure/prisma/prisma-professional-public-specialty-query");
const prisma_service_offer_repository_1 = require("./infrastructure/prisma/prisma-service-offer-repository");
const prisma_catalog_reader_1 = require("./infrastructure/prisma/prisma-catalog-reader");
const prisma_transaction_context_1 = require("./infrastructure/prisma/prisma-transaction-context");
const create_specialty_use_case_1 = require("./application/use-cases/create-specialty.use-case");
const list_active_specialties_use_case_1 = require("./application/use-cases/list-active-specialties.use-case");
const list_inactive_specialties_use_case_1 = require("./application/use-cases/list-inactive-specialties.use-case");
const update_specialty_use_case_1 = require("./application/use-cases/update-specialty.use-case");
const deactivate_specialty_use_case_1 = require("./application/use-cases/deactivate-specialty.use-case");
const restore_specialty_use_case_1 = require("./application/use-cases/restore-specialty.use-case");
const get_specialty_by_id_use_case_1 = require("./application/use-cases/get-specialty-by-id.use-case");
const list_professional_public_specialties_use_case_1 = require("./application/use-cases/list-professional-public-specialties.use-case");
const request_professional_specialty_use_case_1 = require("./application/use-cases/request-professional-specialty.use-case");
const review_professional_specialty_use_case_1 = require("./application/use-cases/review-professional-specialty.use-case");
const create_service_offer_use_case_1 = require("./application/use-cases/create-service-offer.use-case");
const update_service_offer_use_case_1 = require("./application/use-cases/update-service-offer.use-case");
const deactivate_service_offer_use_case_1 = require("./application/use-cases/deactivate-service-offer.use-case");
const list_professional_public_offers_use_case_1 = require("./application/use-cases/list-professional-public-offers.use-case");
const professional_specialty_controller_1 = require("./http/professional-specialty.controller");
const specialty_controller_1 = require("./http/specialty.controller");
const service_offer_controller_1 = require("./http/service-offer.controller");
const professional_specialty_routes_1 = require("./http/professional-specialty.routes");
const service_offer_routes_1 = require("./http/service-offer.routes");
function createCatalogCompositionRoot(deps) {
    const specialtyRepo = new prisma_specialty_repository_1.PrismaSpecialtyRepository();
    const professionalSpecialtyRepo = new prisma_professional_specialty_repository_1.PrismaProfessionalSpecialtyRepository();
    const professionalSpecialtyQuery = new prisma_professional_public_specialty_query_1.PrismaProfessionalPublicSpecialtyQuery();
    const transactionRunner = new prisma_transaction_context_1.PrismaTransactionRunner();
    // Adaptador de lectura reservable para Appointments (Misión 5). No depende de otros puertos.
    const catalogReader = new prisma_catalog_reader_1.PrismaCatalogReader();
    // Casos de uso de taxonomía (Misión 1)
    const createSpecialtyUseCase = new create_specialty_use_case_1.CreateSpecialtyUseCase(specialtyRepo);
    const listActiveSpecialtiesUseCase = new list_active_specialties_use_case_1.ListActiveSpecialtiesUseCase(specialtyRepo);
    const listInactiveSpecialtiesUseCase = new list_inactive_specialties_use_case_1.ListInactiveSpecialtiesUseCase(specialtyRepo);
    const updateSpecialtyUseCase = new update_specialty_use_case_1.UpdateSpecialtyUseCase(specialtyRepo);
    const deactivateSpecialtyUseCase = new deactivate_specialty_use_case_1.DeactivateSpecialtyUseCase(specialtyRepo);
    const restoreSpecialtyUseCase = new restore_specialty_use_case_1.RestoreSpecialtyUseCase(specialtyRepo);
    const getSpecialtyByIdUseCase = new get_specialty_by_id_use_case_1.GetSpecialtyByIdUseCase(specialtyRepo);
    const listProfessionalPublicSpecialtiesUseCase = new list_professional_public_specialties_use_case_1.ListProfessionalPublicSpecialtiesUseCase(deps.affiliationChecker, professionalSpecialtyQuery);
    // Casos de uso de elegibilidad (Misión 2)
    const requestProfessionalSpecialtyUseCase = new request_professional_specialty_use_case_1.RequestProfessionalSpecialtyUseCase(specialtyRepo, professionalSpecialtyRepo, deps.professionalProfilePort, deps.notifications, transactionRunner);
    const reviewProfessionalSpecialtyUseCase = new review_professional_specialty_use_case_1.ReviewProfessionalSpecialtyUseCase(professionalSpecialtyRepo, deps.profileSuspension, deps.notifications, transactionRunner);
    // Casos de uso de ciclo de vida de la oferta (Misión 4)
    const serviceOfferRepo = new prisma_service_offer_repository_1.PrismaServiceOfferRepository();
    const createServiceOfferUseCase = new create_service_offer_use_case_1.CreateServiceOfferUseCase(serviceOfferRepo, specialtyRepo, professionalSpecialtyRepo, deps.offerWriteContext, transactionRunner);
    const updateServiceOfferUseCase = new update_service_offer_use_case_1.UpdateServiceOfferUseCase(serviceOfferRepo, specialtyRepo, professionalSpecialtyRepo, deps.offerWriteContext, deps.offerAppointmentPolicy, transactionRunner);
    const deactivateServiceOfferUseCase = new deactivate_service_offer_use_case_1.DeactivateServiceOfferUseCase(serviceOfferRepo, deps.offerWriteContext, deps.offerAppointmentPolicy, transactionRunner);
    const listProfessionalPublicOffersUseCase = new list_professional_public_offers_use_case_1.ListProfessionalPublicOffersUseCase(deps.affiliationChecker, serviceOfferRepo);
    // Controladores HTTP
    const specialtyController = new specialty_controller_1.SpecialtyController({
        createSpecialtyUseCase,
        listActiveSpecialtiesUseCase,
        listInactiveSpecialtiesUseCase,
        updateSpecialtyUseCase,
        deactivateSpecialtyUseCase,
        restoreSpecialtyUseCase,
        listProfessionalPublicSpecialtiesUseCase,
    });
    const professionalSpecialtyController = new professional_specialty_controller_1.ProfessionalSpecialtyController(requestProfessionalSpecialtyUseCase, reviewProfessionalSpecialtyUseCase, deps.professionalProfilePort);
    const professionalSpecialtyRouter = (0, professional_specialty_routes_1.createProfessionalSpecialtyRouter)(professionalSpecialtyController);
    const serviceOfferController = new service_offer_controller_1.ServiceOfferController({
        createServiceOfferUseCase,
        updateServiceOfferUseCase,
        deactivateServiceOfferUseCase,
        listProfessionalPublicOffersUseCase,
    });
    const serviceOfferRouter = (0, service_offer_routes_1.createServiceOfferRouter)(serviceOfferController);
    return {
        specialtyRepo,
        professionalSpecialtyRepo,
        serviceOfferRepo,
        catalogReader,
        specialtyController,
        professionalSpecialtyController,
        professionalSpecialtyRouter,
        serviceOfferController,
        serviceOfferRouter,
        useCases: {
            createSpecialtyUseCase,
            listActiveSpecialtiesUseCase,
            listInactiveSpecialtiesUseCase,
            updateSpecialtyUseCase,
            deactivateSpecialtyUseCase,
            restoreSpecialtyUseCase,
            getSpecialtyByIdUseCase,
            listProfessionalPublicSpecialtiesUseCase,
            requestProfessionalSpecialtyUseCase,
            reviewProfessionalSpecialtyUseCase,
            createServiceOfferUseCase,
            updateServiceOfferUseCase,
            deactivateServiceOfferUseCase,
            listProfessionalPublicOffersUseCase,
        },
    };
}
