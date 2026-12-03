-- Up Migration

-- B6 (проверка кода): роль приложения записывает в попытку результаты тестов песочницы (submissions.result).
-- Читать result роль не может.

GRANT INSERT (result) ON submissions TO codequest_app;

-- Down Migration

REVOKE INSERT (result) ON submissions FROM codequest_app;
