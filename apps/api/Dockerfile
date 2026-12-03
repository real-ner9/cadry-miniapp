# Built from the repo root: docker build -f apps/api/Dockerfile .
FROM golang:1.27-alpine AS build
WORKDIR /src
COPY apps/api/go.mod apps/api/go.sum ./
RUN go mod download
COPY apps/api/ ./
RUN CGO_ENABLED=0 go build -tags nodynamic -trimpath -ldflags="-s -w" -o /out/api ./cmd/api

# One static binary with the migrations, the sample media and PDFium (WebAssembly) embedded.
# nodynamic keeps the image codecs on their WebAssembly builds: no system libraries to load.
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/api /api
ENV APP_ENV=production
EXPOSE 3003

# The deploy gateway waits for healthy before it calls a release done.
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=3 CMD ["/api", "healthcheck"]

# Pending migrations are applied on start, before the server listens
ENTRYPOINT ["/api"]
