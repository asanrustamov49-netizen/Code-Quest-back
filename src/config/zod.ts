import { z } from "zod";

// Сообщения ошибок валидации — на русском (они уходят клиенту в details[].message).
// Подключается один раз при импорте createApi.
z.config(z.locales.ru());
