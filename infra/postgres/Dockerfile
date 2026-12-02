# Veritabanı imajı (A03, NFR-02): resmî postgres imajı, Alpine düzeltmeleri ve güncel Go ile
# derlenmiş gosu. Resmî imaj yeniden derlenene kadar Trivy'deki HIGH/CRITICAL bulguları kapatır.

# gosu (giriş betiği root'tan postgres kullanıcısına geçerken kullanır) resmî imajda eski Go ile
# derlenmiş; aynı sürüm (1.20), commit'e sabitlenmiş kaynaktan güncel Go ile yeniden derlenir.
FROM golang:1.26-alpine@sha256:ecb67f987aa1a57794c91d19ade7ae0209f2f0f5496aaef9e6ae85ddf92d02ab AS gosu
RUN apk add --no-cache git \
 && git clone --quiet https://github.com/tianon/gosu /src \
 && git -C /src checkout --quiet 29b939aa5bd4dc588af765b8248f6e39150d2565 \
 && cd /src && CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o /usr/local/bin/gosu .

FROM postgres:18-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71
# Resmî imajda düzeltmesi yayımlanmış ama henüz alınmamış Alpine paketleri (busybox, openssl, libxml2…).
RUN apk upgrade --no-cache
COPY --from=gosu /usr/local/bin/gosu /usr/local/bin/gosu
RUN gosu nobody true
