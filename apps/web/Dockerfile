FROM node:20-slim AS build

WORKDIR /app

COPY package.json package-lock.json turbo.json ./
COPY packages/ packages/
COPY apps/web/ apps/web/

RUN npm install
RUN npx turbo run build --filter=web

# Serve with nginx
FROM nginx:alpine

COPY --from=build /app/apps/web/dist /usr/share/nginx/html

# SPA + API proxy. Telegram requires HTTPS — terminate TLS in front of this
# container (Dokploy/Traefik/Caddy) and point the bot's WEBAPP_URL at it.
RUN cat > /etc/nginx/conf.d/default.conf <<'NGINX'
server {
    listen 80;
    root /usr/share/nginx/html;
    index index.html;
    client_max_body_size 20M;

    location / {
        try_files $uri $uri/ /index.html;
        add_header Cache-Control "no-cache, no-store, must-revalidate";
    }

    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    # The PDF viewer's worker is a module; not every nginx knows the extension.
    location ~ \.mjs$ {
        types { }
        default_type application/javascript;
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    location /pdfjs/ {
        expires 30d;
    }

    location /api/ {
        proxy_pass http://BACKEND_HOST:3003;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
NGINX

EXPOSE 80

HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q --spider http://127.0.0.1/ || exit 1

CMD ["sh", "-c", "sed -i \"s|BACKEND_HOST|${BACKEND_HOST:-localhost}|g\" /etc/nginx/conf.d/default.conf && nginx -g 'daemon off;'"]
