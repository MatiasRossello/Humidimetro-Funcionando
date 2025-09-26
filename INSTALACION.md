# 📋 INSTALACIÓN Y CONFIGURACIÓN

## Requisitos del Sistema

- **Node.js** versión 14 o superior
- **Windows** con puerto serie disponible
- **Humidímetro Tesma Plus 2** conectado por RS232/USB

## Instalación

1. **Instalar dependencias:**
   ```bash
   npm install
   ```

2. **Ejecutar el servidor:**
   ```bash
   npm start
   ```

3. **Abrir la aplicación:**
   ```
   http://localhost:3100
   ```

## Configuración del Puerto Serie

El sistema detecta automáticamente el puerto del humidímetro. Si necesita configuración manual:

1. Verificar el puerto COM en el Administrador de Dispositivos
2. El sistema usa configuración: 9600 baudios, 8 bits de datos, sin paridad, 1 bit de parada

## Uso

1. **Conectar el humidímetro** mediante el botón "Conectar"
2. **Realizar lecturas** automáticamente al presionar el botón del equipo
3. **Ver historial** en tiempo real
4. **Exportar datos** mediante las APIs disponibles

## APIs Disponibles

- `GET /api/humedad` - Obtener lectura de humedad
- `POST /api/humedad` - Registrar lectura manual
- `GET /api/lecturas` - Historial de lecturas
- `GET /api/tipos-grano` - Tipos de grano registrados

## Soporte

Para soporte técnico, consultar la documentación en README.md
