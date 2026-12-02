# Portales por usuario

Administración tiene acceso a Administración, Gerencia, Vendedor y Freelance. En **Administración → Gestionar usuarios → Editar** se elige el perfil principal y se marcan uno o varios portales adicionales. El perfil principal conserva su acceso. La contraseña puede dejarse vacía al editar para conservarla.

El selector **Portal** en la cabecera cambia al portal elegido sin volver a ingresar credenciales. Cada sesión conserva su portal activo. El servidor valida que siga autorizado en cada petición; al retirar o cambiar accesos se cierran las sesiones de esa cuenta. Las cuentas existentes conservan su perfil y no reciben portales adicionales automáticamente, salvo Administración.

La migración aditiva `multi_portal_access_profiles` agrega `crm.users.portal_roles` y `crm.sessions.portal_role`, con comprobaciones de los cuatro valores permitidos; NULL hereda el perfil principal. No modifica los usuarios ni sus contraseñas. Ejecutar la migración antes de `python3 server/install-portal-access.py`.
