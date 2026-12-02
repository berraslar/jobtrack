# Yedekleme aracı: veritabanıyla aynı sürüm pg_dump + age (açık anahtarlı, kimlik doğrulamalı şifreleme).
FROM postgres:18-alpine@sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71
# Alpine düzeltmeleri (A03); gosu yalnızca resmî giriş betiği içindir, bu imaj kullanmaz: kaldırılır.
RUN apk upgrade --no-cache && apk add --no-cache age && rm /usr/local/bin/gosu
COPY infra/backup/backup.sh /usr/local/bin/backup.sh
USER postgres
ENTRYPOINT ["/usr/local/bin/backup.sh"]
