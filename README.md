# Sistema de Humidímetro Tesma Plus 2

Sistema profesional para la comunicación y gestión de humidímetro Tesma Plus 2 mediante protocolo RS232, con interfaz web moderna y API REST completa.

## Características Principales

- **Comunicación RS232** con protocolo específico Tesma Plus 2
- **Interfaz web moderna** con diseño responsivo
- **API REST completa** para integración con sistemas externos
- **Base de datos SQLite** para almacenamiento de lecturas
- **Tiempo real** con actualización automática configurable
- **Exportación de datos** a Excel y gráficos
- **Sistema robusto** con manejo de errores y reconexión automática

## Requisitos del Sistema

- Node.js 16 o superior
- Puerto RS232/USB disponible
- Humidímetro Tesma Plus 2
- Windows, Linux o macOS

## Instalación y Configuración

### Paso 1: Instalación de dependencias
```bash
npm install
```

### Paso 2: Configuración del puerto serial
Editar la configuración en la interfaz web o directamente en la base de datos.

### Paso 3: Inicio del sistema
```bash
npm start
```

### Paso 4: Acceso a la aplicación
Abrir navegador en: `http://localhost:3100`

## Interfaz de Programación de Aplicaciones (API REST)

El sistema proporciona una API REST completa para integración:

### Endpoints principales

| Método | Endpoint | Descripción |
|--------|----------|-------------|
| GET | `/api/humedad` | Obtener lectura actual de humedad |
| POST | `/api/conectar` | Conectar al humidímetro |
| POST | `/api/desconectar` | Desconectar del humidímetro |
| GET | `/api/estado` | Estado de conexión |
| GET | `/api/configuracion` | Configuración actual |
| POST | `/api/configuracion` | Actualizar configuración |

### Ejemplos de uso

**Consulta de humedad:**
```bash
curl -X GET http://localhost:3100/api/humedad
```

**Establecer conexión con humidímetro:**
```bash
curl -X POST http://localhost:3100/api/conectar \
  -H "Content-Type: application/json" \
  -d '{"puerto": "COM4", "velocidad": 9600}'
```

## Estructura del Proyecto

```
├── app.js                    # Servidor principal Express
├── database.js               # Configuración base de datos SQLite
├── serialManager.js          # Gestión comunicación RS232
├── humidimetro-completo.html # Interfaz web principal
├── humidimetro-completo.js   # JavaScript del frontend
├── humidimetro.db           # Base de datos SQLite
├── package.json             # Dependencias del proyecto
└── exports/                 # Archivos exportados (Excel, gráficos)
```

## Configuración Avanzada

### Parámetros del Puerto Serial
- **Velocidad de transmisión**: 9600 baud (configurable)
- **Bits de datos**: 8
- **Bits de parada**: 1
- **Control de paridad**: Ninguna

### Configuración de Base de Datos
El sistema utiliza SQLite para almacenar:
- Lecturas de humedad y temperatura
- Configuración del sistema
- Historial de conexiones
- Estadísticas de uso

## Funcionalidades de la Interfaz

### Panel de Control Principal
- **Monitoreo en tiempo real** de niveles de humedad
- **Indicador visual del estado** de conexión
- **Controles de operación**: Conectar, Desconectar, Actualizar, Auto-actualizar
- **Consola de eventos** en tiempo real

### Panel de Configuración del Sistema
- **Configuración de puerto** de comunicación serial
- **Parámetros de actualización** automática
- **Administración de exportaciones**

### Panel de Estadísticas y Reportes
- **Visualización gráfica** en tiempo real
- **Historial de mediciones**
- **Generación de reportes** en formato Excel

## Desarrollo y Mantenimiento

### Sistema de Registro de Eventos (Logs)
El sistema registra eventos en tiempo real visibles en la interfaz web, incluyendo:
- Eventos de conexión y desconexión
- Resultados de lecturas exitosas y errores de comunicación
- Modificaciones de configuración del sistema

### Resolución de Problemas (Troubleshooting)
1. **Verificar disponibilidad del puerto serial**
2. **Confirmar velocidad de comunicación**
3. **Analizar registros de eventos** para identificar errores específicos
4. **Ejecutar reinicio del servicio** cuando sea necesario

## Soporte Técnico

Para asistencia técnica o reporte de incidencias:
- Consultar registros del sistema
- Verificar configuración del puerto de comunicación
- Comprobar integridad de la conexión física del humidímetro

## Licencia

Ver archivo `LICENSE` para detalles de la licencia.
