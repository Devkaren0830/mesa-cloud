# Imagen de la API para despliegue (Render u otro host con Docker).
# Construir desde la raíz del repo:  docker build -f backend/Restaurant.Api/Dockerfile .
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY backend/Restaurant.Api/Restaurant.Api.csproj backend/Restaurant.Api/
RUN dotnet restore backend/Restaurant.Api/Restaurant.Api.csproj
COPY backend/Restaurant.Api/ backend/Restaurant.Api/
RUN dotnet publish backend/Restaurant.Api/Restaurant.Api.csproj -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app .
# El host (Render) termina TLS y reenvía X-Forwarded-For/Proto: sin esto, el rate limit por IP
# vería a todos los clientes con la IP del proxy.
ENV ASPNETCORE_FORWARDEDHEADERS_ENABLED=true \
    ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "Restaurant.Api.dll"]
