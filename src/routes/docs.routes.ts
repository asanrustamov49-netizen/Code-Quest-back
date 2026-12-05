import { Router } from "express";
import swaggerUi from "swagger-ui-express";
import { openApiSpec } from "../docs/openapi";

/**
 * Документация API для клиентов (Flutter, web): `GET /docs` — Swagger UI,
 * `GET /docs/openapi.json` — спецификация OpenAPI 3.1 (импорт в Postman, генерация Dart-клиента).
 * Секретов не содержит; доступна без токена. «Try it out» шлёт запросы на этот же сервер.
 */
export function createDocsRouter(): Router {
  const router = Router();
  router.get("/openapi.json", (_req, res) => {
    res.json(openApiSpec);
  });
  router.use(
    "/",
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec, {
      customSiteTitle: "CodeQuest API — документация",
      swaggerOptions: { persistAuthorization: true, docExpansion: "list", tryItOutEnabled: true },
    }),
  );
  return router;
}
