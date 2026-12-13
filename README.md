# Ruleta de amigo secreto (Vercel)

## Publicarla (una sola vez)

1. Crea una cuenta en https://vercel.com
2. En una terminal, dentro de esta carpeta (necesitas Node.js): `npx vercel`
   Acepta las opciones por defecto.
   Alternativa sin terminal: sube la carpeta a un repositorio de GitHub e impórtalo en Vercel.
3. En el proyecto de Vercel, abre **Storage**, agrega **Upstash (Redis)** con el plan gratuito y conéctalo al proyecto.
4. En **Settings > Environment Variables** crea `ADMIN_PIN` con tu PIN (usa 8 caracteres o más).
5. Vuelve a publicar para que tome los cambios: `npx vercel --prod` (o "Redeploy" en la web).

## Usarla

1. Abre tu dirección de producción (algo como `https://tu-proyecto.vercel.app`).
2. Entra en **Organizador** con tu PIN. Ahí están las personas iniciales.
3. Agrega, renombra o quita personas, y envía a cada quien su enlace (botón WhatsApp o Copiar).
4. Antes del sorteo real, si hiciste pruebas, usa **Borrar resultados**.

Copia siempre los enlaces desde la dirección de producción, no desde una de vista previa.
