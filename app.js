const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { ChartJSNodeCanvas } = require('chartjs-node-canvas');
const XLSX = require('xlsx');

const SerialManager = require('./serialManager');
const Database = require('./database');

const app = express();
const PORT = process.env.PORT || 3100;

// =============================================================================
// CONFIGURACIÓN DEL SERVIDOR
// =============================================================================

app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static('public'));
app.use(express.static(path.join(__dirname))); // Servir archivos HTML desde la raíz
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', true);

// =============================================================================
// INICIALIZACIÓN
// =============================================================================

let serialManager = new SerialManager();
let db = new Database();
let ultimaConfiguracion = null;

// =============================================================================
// FUNCIÓN PARA OBTENER IP LOCAL DINÁMICAMENTE
// =============================================================================

function obtenerIPLocal() {
    const interfaces = os.networkInterfaces();
    for (const interfaceName in interfaces) {
        const networkInterface = interfaces[interfaceName];
        for (const alias of networkInterface) {
            if (alias.family === 'IPv4' && !alias.internal) {
                return alias.address;
            }
        }
    }
    return 'localhost'; // fallback
}

// Variable global con la IP local
const IP_LOCAL = obtenerIPLocal();
console.log(`Dirección IP local detectada: ${IP_LOCAL}`);

// =============================================================================
// CARGA DE CONFIGURACIÓN
// =============================================================================

// Cargar configuración al iniciar
async function cargarConfiguracion() {
    try {
        ultimaConfiguracion = await db.getConfig();
        if (ultimaConfiguracion) {
            console.log('Configuración del sistema cargada:', ultimaConfiguracion);
            try {
                await serialManager.configure({
                    port: ultimaConfiguracion.puerto,
                    baudRate: ultimaConfiguracion.velocidad,
                    dataBits: ultimaConfiguracion.bits_datos,
                    stopBits: ultimaConfiguracion.bits_parada,
                    parity: ultimaConfiguracion.paridad
                });
                console.log('SerialManager configurado correctamente');
            } catch (configError) {
                console.warn('ADVERTENCIA: Error configurando SerialManager:', configError.message);
                // No interrumpir el inicio del servidor por problemas de puerto serie
            }
        }
    } catch (error) {
        console.error('ERROR: Error cargando configuración:', error);
        // No interrumpir el inicio del servidor
    }
}

// =============================================================================
// MIDDLEWARE PARA REGISTRO DE PETICIONES
// =============================================================================

const registrarPeticionAPI = async (req, res, next) => {
    const tiempoInicio = Date.now();
    
    // Capturar información de la petición
    const datosOriginal = {
        endpoint: req.originalUrl,
        metodo: req.method,
        ip_cliente: req.ip || req.connection.remoteAddress,
        user_agent: req.headers['user-agent'] || 'Desconocido'
    };

    // Continuar con el procesamiento
    const originalSend = res.send;
    res.send = function(data) {
        const tiempoFin = Date.now();
        const tiempoRespuesta = tiempoFin - tiempoInicio;
        
        // Analizar la respuesta
        let datosRespuesta = null;
        let pesoObtenido = null;
        let tipoGrano = 'No especificado';
        let exitosa = res.statusCode >= 200 && res.statusCode < 300;
        
        try {
            datosRespuesta = JSON.parse(data);
            if (datosRespuesta.datos) {
                if (datosRespuesta.datos.peso) {
                    pesoObtenido = datosRespuesta.datos.peso;
                }
                if (datosRespuesta.datos.humidity) {
                    pesoObtenido = datosRespuesta.datos.humidity;
                }
                if (datosRespuesta.datos.tipoGrano) {
                    tipoGrano = datosRespuesta.datos.tipoGrano;
                }
            }
        } catch (e) {
            // Respuesta no es JSON válido
        }

        // DESHABILITADO: No guardar cada petición API para evitar saturar la BD
        // db.saveApiRequest() - Comentado para evitar spam en base de datos

        originalSend.call(this, data);
    };

    next();
};

// =============================================================================
// FUNCIONES AUXILIARES
// =============================================================================

// Función para parsear peso del protocolo Aries V33B
function parseWeight(data) {
    try {
        const lines = data.toString().split('\r\n');
        
        if (lines.length >= 3) {
            const weightLine = lines[1];
            const flagsLine = lines[2];
            
            const weight = parseFloat(weightLine.trim());
            const flags = parseInt(flagsLine.trim());
            
            if (!isNaN(weight)) {
                return {
                    weight: weight / 100, // Convertir de gramos a kilogramos (dividir por 100)
                    unit: 'kg',
                    status: determineStatus(flags),
                    timestamp: new Date().toISOString(),
                    flags: flags
                };
            }
        }
        return null;
    } catch (error) {
        console.error('Error parseando peso:', error);
        return null;
    }
}

function determineStatus(flags) {
    if (flags & 0x01) return 'MOTION';
    if (flags & 0x02) return 'OVERLOAD';
    if (flags & 0x04) return 'UNDERLOAD';
    return 'ESTABLE';
}

// =============================================================================
// RUTAS PRINCIPALES
// =============================================================================

app.get('/', (req, res) => {
    // Redireccionar a la página que funciona
    res.redirect('/humidimetro-completo.html');
});

// Aplicar middleware de registro a todas las APIs
// DESHABILITADO: Middleware de registro para evitar saturar la BD
// app.use('/api/', registrarPeticionAPI);

// =============================================================================
// APIS DEL SISTEMA
// =============================================================================

// API - Obtener puertos disponibles
app.get('/api/puertos', async (req, res) => {
    try {
        const puertos = await SerialManager.getAvailablePorts();
        
        res.json({
            exitoso: true,
            datos: puertos,
            mensaje: 'Puertos obtenidos exitosamente'
        });
    } catch (error) {
        console.error('ERROR: Error obteniendo puertos:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al obtener lista de puertos'
        });
    }
});

// API - Configuración
app.post('/api/configurar', async (req, res) => {
    try {
        const config = {
            puerto: req.body.puerto,
            velocidad: parseInt(req.body.velocidad) || 9600,
            bits_datos: parseInt(req.body.bits_datos) || 8,
            bits_parada: parseInt(req.body.bits_parada) || 1,
            paridad: req.body.paridad || 'none',
            intervalo_actualizacion: parseFloat(req.body.intervalo_actualizacion) || 2,
            idioma: req.body.idioma || 'es'
        };

        await db.saveConfig(config);
        await serialManager.configure({
            port: config.puerto,
            baudRate: config.velocidad,
            dataBits: config.bits_datos,
            stopBits: config.bits_parada,
            parity: config.paridad
        });

        ultimaConfiguracion = config;

        res.json({
            exitoso: true,
            datos: config,
            mensaje: 'Configuración guardada exitosamente'
        });
    } catch (error) {
        console.error('ERROR: Error configurando:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al guardar configuración'
        });
    }
});

// API - Obtener configuración actual
app.post('/api/obtener-configuracion', async (req, res) => {
    try {
        const config = await db.getConfig();
        
        if (config) {
            res.json({
                exitoso: true,
                datos: {
                    puerto: config.puerto || '',
                    velocidad: config.velocidad || 9600,
                    bits_datos: config.bits_datos || 8,
                    bits_parada: config.bits_parada || 1,
                    paridad: config.paridad || 'none',
                    intervalo_actualizacion: config.intervalo_actualizacion || 2,
                    idioma: config.idioma || 'es'
                },
                mensaje: 'Configuración obtenida exitosamente'
            });
        } else {
            res.json({
                exitoso: true,
                datos: {
                    puerto: '',
                    velocidad: 9600,
                    bits_datos: 8,
                    bits_parada: 1,
                    paridad: 'none',
                    intervalo_actualizacion: 2,
                    idioma: 'es'
                },
                mensaje: 'Configuración por defecto (no hay configuración guardada)'
            });
        }
    } catch (error) {
        console.error('ERROR: Error obteniendo configuración:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al obtener configuración'
        });
    }
});

// API - Conectar báscula
app.post('/api/conectar', async (req, res) => {
    try {
        // Verificar si ya está conectado
        if (serialManager.isConnected()) {
            return res.json({
                exitoso: true,
                datos: {
                    conectado: true,
                    puerto: serialManager.getConfig().port || 'No configurado',
                    timestamp: new Date().toISOString()
                },
                mensaje: 'Báscula ya está conectada'
            });
        }
        
        await serialManager.connect();
        
        // Configurar callbacks
        serialManager.onData((data) => {
            const weight = parseWeight(data);
            if (weight !== null) {
                console.log(`Datos de peso recibidos: ${weight.weight} ${weight.unit}`);
            }
        });

        res.json({
            exitoso: true,
            datos: {
                conectado: true,
                puerto: serialManager.getConfig().port || 'No configurado',
                timestamp: new Date().toISOString()
            },
            mensaje: 'Humidímetro conectado exitosamente'
        });
    } catch (error) {
        console.error('ERROR: Error conectando:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al conectar humidímetro'
        });
    }
});

// API - Desconectar humidímetro
app.post('/api/desconectar', async (req, res) => {
    try {
        await serialManager.disconnect();
        
        res.json({
            exitoso: true,
            datos: {
                conectado: false,
                timestamp: new Date().toISOString()
            },
            mensaje: 'Humidímetro desconectado exitosamente'
        });
    } catch (error) {
        console.error('ERROR: Error desconectando:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al desconectar humidímetro'
        });
    }
});

// API - Obtener peso
app.post('/api/peso', async (req, res) => {
    try {
        if (!serialManager.isConnected()) {
            return res.status(400).json({
                exitoso: false,
                error: 'Humidímetro no conectado',
                mensaje: 'Conecte el humidímetro primero'
            });
        }

        // Verificar el estado actual del SerialManager
        const status = serialManager.getStatus();
        
        // Si estamos en estado WAITING_DATA, no devolver peso válido
        if (status.scaleStatus === 'WAITING_DATA') {
            return res.json({
                exitoso: true,
                datos: {
                    peso: null,
                    unidad: 'kg',
                    estado: 'WAITING_DATA',
                    timestamp: new Date().toISOString(),
                    id_lectura: null,
                    ip_cliente: req.ip
                },
                mensaje: 'Esperando datos de la báscula'
            });
        }

        const lastWeight = serialManager.getLastWeight();
        
        if (!lastWeight || lastWeight.weight === null || lastWeight.weight === undefined) {
            // Intentar obtener un peso fresco
            try {
                const freshWeight = await serialManager.requestWeight();
                
                if (freshWeight && freshWeight.weight !== null && freshWeight.weight !== undefined) {
                    // Solo guardar en BD si la llamada es externa (no desde el frontend interno)
                    const referer = req.get('Referer') || req.get('referer') || '';
                    const isInternalCall = referer.includes('localhost:3100') || 
                                         referer.includes('127.0.0.1:3100') || 
                                         referer.includes(`${IP_LOCAL}:3100`);
                    
                    let lecturaId = null;
                    if (!isInternalCall) {
                        try {
                            lecturaId = await db.saveReading(
                                freshWeight.weight, 
                                null, 
                                req.get('User-Agent'), 
                                freshWeight.tipoGrano || 'No especificado'
                            );
                            console.log(`[POST EXTERNO] Peso guardado automáticamente: ${freshWeight.weight} kg - Grano: ${freshWeight.tipoGrano || 'No especificado'} (ID: ${lecturaId})`);
                        } catch (dbError) {
                            console.error('ERROR: Error guardando peso (POST externo):', dbError);
                        }
                    } else {
                        console.log(`[POST INTERNO] Peso consultado (no almacenado): ${freshWeight.weight} kg`);
                    }
                    
                    return res.json({
                        exitoso: true,
                        datos: {
                            peso: freshWeight.weight,
                            unidad: freshWeight.unit || 'kg',
                            estado: 'CONNECTED',
                            timestamp: freshWeight.timestamp || new Date().toISOString(),
                            id_lectura: lecturaId,
                            ip_cliente: req.ip
                        },
                        mensaje: lecturaId ? 'Peso obtenido y guardado exitosamente' : 'Peso obtenido exitosamente'
                    });
                } else {
                    return res.status(404).json({
                        exitoso: false,
                        error: 'No hay lecturas disponibles',
                        mensaje: 'No se han recibido datos de peso'
                    });
                }
                
            } catch (requestError) {
                console.warn('ADVERTENCIA: Error solicitando peso:', requestError.message);
                return res.status(503).json({
                    exitoso: false,
                    error: 'Error de comunicación',
                    mensaje: 'No se han recibido datos de peso'
                });
            }
        }

        // Solo guardar en BD si la llamada es externa (no desde el frontend interno) - POST
        const referer = req.get('Referer') || req.get('referer') || '';
        const isInternalCall = referer.includes('localhost:3100') || 
                             referer.includes('127.0.0.1:3100') || 
                             referer.includes(`${IP_LOCAL}:3100`);
        
        let lecturaId = null;
        if (!isInternalCall) {
            try {
                lecturaId = await db.saveReading(
                    lastWeight.weight, 
                    null, 
                    req.get('User-Agent'), 
                    lastWeight.tipoGrano || 'No especificado'
                );
                console.log(`[POST EXTERNO] Peso guardado automáticamente: ${lastWeight.weight} kg - Grano: ${lastWeight.tipoGrano || 'No especificado'} (ID: ${lecturaId})`);
            } catch (dbError) {
                console.error('ERROR: Error guardando peso (POST externo):', dbError);
            }
        } else {
            console.log(`[POST INTERNO] Peso consultado (no almacenado): ${lastWeight.weight} kg`);
        }
        
        res.json({
            exitoso: true,
            datos: {
                peso: lastWeight.weight,
                unidad: lastWeight.unit || 'kg',
                estado: lastWeight.status || 'CONNECTED',
                timestamp: lastWeight.timestamp || new Date().toISOString(),
                id_lectura: lecturaId,
                ip_cliente: req.ip
            },
            mensaje: lecturaId ? 'Peso obtenido y guardado exitosamente' : 'Peso obtenido exitosamente'
        });
        
    } catch (error) {
        console.error('ERROR: Error obteniendo peso:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al obtener peso'
        });
    }
});

// API - Guardar peso manualmente
app.post('/api/guardar-peso', async (req, res) => {
    try {
        const { peso } = req.body;
        
        if (!peso || isNaN(peso)) {
            return res.status(400).json({
                exitoso: false,
                error: 'Peso inválido',
                mensaje: 'Debe proporcionar un peso válido'
            });
        }

        // Guardar lectura en base de datos
        const readingId = await db.saveReading(
            parseFloat(peso),
            null,
            req.headers['user-agent'],
            req.body.tipoGrano || 'No especificado'
        );

        res.json({
            exitoso: true,
            datos: {
                peso: parseFloat(peso),
                unidad: 'kg',
                id_lectura: readingId,
                timestamp: new Date().toISOString(),
                ip_cliente: req.ip
            },
            mensaje: 'Peso guardado exitosamente'
        });
        
    } catch (error) {
        console.error('ERROR: Error guardando peso:', error);
        res.status(500).json({
            exitoso: false,
            error: 'Error interno del servidor',
            mensaje: 'No se pudo guardar el peso'
        });
    }
});

// API para limpiar tabla peticiones_api (saturada)
app.post('/api/limpiar-peticiones', async (req, res) => {
    try {
        // Primero obtener el conteo
        const conteoAntes = await db.getApiRequestsCount();
        
        // Limpiar la tabla completamente
        await new Promise((resolve, reject) => {
            db.db.run(`DELETE FROM peticiones_api`, [], function(err) {
                if (err) {
                    console.error('Error limpiando tabla peticiones_api:', err);
                    reject(err);
                } else {
                    console.log(`Tabla peticiones_api limpiada completamente. ${this.changes} registros eliminados.`);
                    resolve(this.changes);
                }
            });
        });
        
        res.json({
            exitoso: true,
            mensaje: `Tabla peticiones_api limpiada exitosamente. ${conteoAntes} registros eliminados.`,
            datos: {
                registros_eliminados: conteoAntes,
                tabla: 'peticiones_api'
            }
        });
        
    } catch (error) {
        console.error('Error en limpiar-peticiones:', error);
        res.status(500).json({
            exitoso: false,
            mensaje: `Error limpiando tabla peticiones_api: ${error.message}`,
            error: error.message
        });
    }
});

// API para verificar conteo de peticiones_api
app.get('/api/conteo-peticiones', async (req, res) => {
    try {
        const conteo = await db.getApiRequestsCount();
        
        res.json({
            exitoso: true,
            mensaje: `La tabla peticiones_api tiene ${conteo} registros`,
            datos: {
                conteo_registros: conteo,
                tabla: 'peticiones_api',
                estado: conteo > 10000 ? 'SATURADA' : conteo > 1000 ? 'ALTA' : 'NORMAL'
            }
        });
        
    } catch (error) {
        console.error('Error obteniendo conteo:', error);
        res.status(500).json({
            exitoso: false,
            mensaje: `Error obteniendo conteo: ${error.message}`,
            error: error.message
        });
    }
});

app.post('/api/estado', async (req, res) => {
    try {
        const conectado = serialManager.isConnected();
        const ultimoPeso = serialManager.getLastWeight();
        const configActual = serialManager.getConfig();
        
        const estado = {
            conectado: conectado,
            puerto: configActual.port || 'No configurado',
            velocidad: configActual.baudRate || 9600,
            ultima_lectura: ultimoPeso ? {
                peso: ultimoPeso.weight,
                unidad: ultimoPeso.unit || 'kg',
                timestamp: ultimoPeso.timestamp,
                estado: ultimoPeso.status
            } : null,
            configuracion: ultimaConfiguracion,
            servidor: {
                tiempo_funcionamiento: process.uptime(),
                uso_memoria: process.memoryUsage(),
                hora_servidor: new Date().toISOString()
            }
        };
        
        res.json({
            exitoso: true,
            datos: estado,
            mensaje: 'Estado obtenido exitosamente'
        });
        
    } catch (error) {
        console.error('ERROR: Error obteniendo estado:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al obtener estado'
        });
    }
});

// API - Estadísticas
app.post('/api/estadisticas', async (req, res) => {
    try {
        const estadisticasAPI = await db.getApiStatistics();
        const historicosPesos = await db.getHumedadHistory(100);
        
        // Calcular estadísticas de pesos
        const pesos = historicosPesos.map(h => h.weight).filter(p => p !== null);
        const estadisticasPesos = {
            total_lecturas: pesos.length,
            peso_promedio: pesos.length > 0 ? (pesos.reduce((a, b) => a + b, 0) / pesos.length) : 0,
            peso_minimo: pesos.length > 0 ? Math.min(...pesos) : 0,
            peso_maximo: pesos.length > 0 ? Math.max(...pesos) : 0
        };

        res.json({
            exitoso: true,
            datos: {
                api: estadisticasAPI,
                pesos: estadisticasPesos,
                servidor: {
                    tiempo_funcionamiento: process.uptime(),
                    memoria_usada: process.memoryUsage(),
                    fecha_consulta: new Date().toISOString()
                }
            },
            mensaje: 'Estadísticas obtenidas exitosamente'
        });
        
    } catch (error) {
        console.error('ERROR: Error obteniendo estadísticas:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al obtener estadísticas'
        });
    }
});

// API - Exportar a Excel
app.post('/api/exportar-excel', async (req, res) => {
    try {
        const { tipo, fecha_inicio, fecha_fin } = req.body;
        
        let datos = [];
        let nombreArchivo = '';
        
        if (tipo === 'pesos') {
            datos = await db.getHumedadHistory(1000, fecha_inicio, fecha_fin);
            nombreArchivo = `pesos_${new Date().toISOString().slice(0, 10)}.xlsx`;
        } else if (tipo === 'api') {
            datos = await db.getApiRequests(fecha_inicio, fecha_fin);
            nombreArchivo = `peticiones_api_${new Date().toISOString().slice(0, 10)}.xlsx`;
        }

        // Crear libro de Excel
        const workbook = XLSX.utils.book_new();
        const worksheet = XLSX.utils.json_to_sheet(datos);
        XLSX.utils.book_append_sheet(workbook, worksheet, tipo);
        
        // Asegurar que existe la carpeta exports
        const exportsDir = path.join(__dirname, 'exports');
        if (!fs.existsSync(exportsDir)) {
            fs.mkdirSync(exportsDir, { recursive: true });
        }
        
        const rutaArchivo = path.join(exportsDir, nombreArchivo);
        XLSX.writeFile(workbook, rutaArchivo);
        
        // Registrar exportación
        await db.saveExport({
            tipo: tipo,
            nombre_archivo: nombreArchivo,
            fecha_inicio: fecha_inicio,
            fecha_fin: fecha_fin,
            total_registros: datos.length,
            ruta_archivo: rutaArchivo
        });

        res.json({
            exitoso: true,
            datos: {
                archivo: nombreArchivo,
                registros: datos.length,
                ruta: rutaArchivo,
                url_descarga: `/exports/${nombreArchivo}`
            },
            mensaje: 'Archivo Excel generado exitosamente'
        });
        
    } catch (error) {
        console.error('ERROR: Error exportando Excel:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al generar archivo Excel'
        });
    }
});

// API - Generar gráfico de pesos
app.post('/api/grafico-pesos', async (req, res) => {
    try {
        const { fecha_inicio, fecha_fin, limite = 50 } = req.body;
        
        const datos = await db.getHumedadHistory(limite, fecha_inicio, fecha_fin);
        
        // Configurar Chart.js
        const width = 800;
        const height = 400;
        const chartJSNodeCanvas = new ChartJSNodeCanvas({ width, height });
        
        const configuration = {
            type: 'line',
            data: {
                labels: datos.map(d => new Date(d.timestamp).toLocaleString('es-ES')),
                datasets: [{
                    label: 'Peso (kg)',
                    data: datos.map(d => d.weight),
                    borderColor: '#3b82f6',
                    backgroundColor: 'rgba(59, 130, 246, 0.1)',
                    borderWidth: 2,
                    fill: true
                }]
            },
            options: {
                responsive: true,
                plugins: {
                    title: {
                        display: true,
                        text: 'Historial de Pesos - Báscula Aries V33B'
                    },
                    legend: {
                        display: true
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        title: {
                            display: true,
                            text: 'Peso (kg)'
                        }
                    },
                    x: {
                        title: {
                            display: true,
                            text: 'Tiempo'
                        }
                    }
                }
            }
        };
        
        const imageBuffer = await chartJSNodeCanvas.renderToBuffer(configuration);
        
        // Guardar imagen
        const exportsDir = path.join(__dirname, 'exports');
        if (!fs.existsSync(exportsDir)) {
            fs.mkdirSync(exportsDir, { recursive: true });
        }
        
        const nombreArchivo = `grafico_pesos_${new Date().toISOString().slice(0, 10)}.png`;
        const rutaArchivo = path.join(exportsDir, nombreArchivo);
        fs.writeFileSync(rutaArchivo, imageBuffer);

        res.json({
            exitoso: true,
            datos: {
                archivo: nombreArchivo,
                registros: datos.length,
                ruta: rutaArchivo,
                url_imagen: `/exports/${nombreArchivo}`
            },
            mensaje: 'Gráfico generado exitosamente'
        });
        
    } catch (error) {
        console.error('ERROR: Error generando gráfico:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al generar gráfico'
        });
    }
});

// API - Historial de lecturas
app.post('/api/historial', async (req, res) => {
    try {
        const limite = parseInt(req.body.limite) || 100;
        const lecturas = await db.getReadings(limite);
        
        res.json({
            exitoso: true,
            datos: lecturas,
            mensaje: 'Historial obtenido exitosamente'
        });
    } catch (error) {
        console.error('ERROR: Error obteniendo historial:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al obtener historial'
        });
    }
});

// =============================================================================
// APIS ESPECÍFICAS PARA HUMIDÍMETRO TESMA PLUS 2
// =============================================================================

// API - Obtener humedad
app.post('/api/humedad', async (req, res) => {
    try {
        if (!serialManager.isConnected()) {
            return res.status(400).json({
                exitoso: false,
                error: 'Humidímetro no conectado',
                mensaje: 'Conecte el humidímetro primero'
            });
        }

        const status = serialManager.getStatus();
        
        if (status.scaleStatus === 'WAITING_DATA') {
            return res.json({
                exitoso: true,
                datos: {
                    humedad: null,
                    unidad: '%',
                    estado: 'WAITING_DATA',
                    timestamp: new Date().toISOString(),
                    ip_cliente: req.ip
                },
                mensaje: 'Esperando datos del humidímetro'
            });
        }

        // Obtener la última lectura disponible directamente (sin solicitar nueva)
        const lastReading = serialManager.getStatus().lastReading;
        
        if (lastReading && lastReading.humidity !== null && lastReading.humidity !== undefined) {
            // Solo guardar en BD si la llamada es externa
            const referer = req.get('Referer') || req.get('referer') || '';
            const isInternalCall = referer.includes('localhost:3100') || 
                                 referer.includes('127.0.0.1:3100') || 
                                 referer.includes(`${IP_LOCAL}:3100`);
            
            let lecturaId = null;
            if (!isInternalCall) {
                try {
                    lecturaId = await db.saveReading(
                        lastReading.humidity, 
                        null, 
                        req.get('User-Agent'), 
                        lastReading.tipoGrano || 'No especificado'
                    );
                    console.log(`[HUMEDAD EXTERNO POST] Lectura guardada: ${lastReading.humidity}% - Grano: ${lastReading.tipoGrano || 'No especificado'} (ID: ${lecturaId})`);
                } catch (dbError) {
                    console.error('ERROR: Error guardando humedad (POST externo):', dbError);
                }
            } else {
                console.log(`[HUMEDAD INTERNO POST] Lectura consultada: ${lastReading.humidity}%`);
            }
            
            return res.json({
                exitoso: true,
                datos: {
                    humedad: lastReading.humidity,
                    tipoGrano: lastReading.tipoGrano || 'No especificado',
                    unidad: lastReading.unit || '%',
                    estado: lastReading.status || 'ESTABLE',
                    timestamp: lastReading.timestamp || new Date().toISOString(),
                    id_lectura: lecturaId,
                    ip_cliente: req.ip
                },
                mensaje: lecturaId ? 'Humedad obtenida y guardada exitosamente' : 'Humedad obtenida exitosamente'
            });
        }
        
        // Si no hay lectura disponible, intentar solicitar una nueva (solo como fallback)
        try {
            const reading = await serialManager.requestHumidity();
            
            if (reading && reading.humidity !== null && reading.humidity !== undefined) {
                // Solo guardar en BD si la llamada es externa
                const referer = req.get('Referer') || req.get('referer') || '';
                const isInternalCall = referer.includes('localhost:3100') || 
                                     referer.includes('127.0.0.1:3100') || 
                                     referer.includes(`${IP_LOCAL}:3100`);
                
                let lecturaId = null;
                if (!isInternalCall) {
                    try {
                        lecturaId = await db.saveReading(
                            reading.humidity, 
                            null, 
                            req.get('User-Agent'), 
                            reading.tipoGrano || 'No especificado'
                        );
                        console.log(`[HUMEDAD EXTERNO] Lectura guardada: ${reading.humidity}% - Grano: ${reading.tipoGrano || 'No especificado'} (ID: ${lecturaId})`);
                    } catch (dbError) {
                        console.error('ERROR: Error guardando humedad (POST externo):', dbError);
                    }
                } else {
                    console.log(`[HUMEDAD INTERNO] Lectura consultada: ${reading.humidity}%`);
                }
                
                return res.json({
                    exitoso: true,
                    datos: {
                        humedad: reading.humidity,
                        tipoGrano: reading.tipoGrano || 'No especificado',
                        unidad: reading.unit || '%',
                        estado: reading.status || 'ESTABLE',
                        timestamp: reading.timestamp || new Date().toISOString(),
                        id_lectura: lecturaId,
                        ip_cliente: req.ip
                    },
                    mensaje: lecturaId ? 'Humedad obtenida y guardada exitosamente' : 'Humedad obtenida exitosamente'
                });
            } else {
                return res.status(404).json({
                    exitoso: false,
                    error: 'No hay lecturas disponibles',
                    mensaje: 'No se han recibido datos de humedad'
                });
            }
            
        } catch (requestError) {
            console.warn('ADVERTENCIA: Error solicitando humedad:', requestError.message);
            return res.status(503).json({
                exitoso: false,
                error: 'Error de comunicación',
                mensaje: 'No se han recibido datos de humedad'
            });
        }
        
    } catch (error) {
        console.error('ERROR: Error obteniendo humedad:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al obtener humedad'
        });
    }
});

// API - Calibrar humidímetro
app.post('/api/calibrar', async (req, res) => {
    try {
        if (!serialManager.isConnected()) {
            return res.status(400).json({
                exitoso: false,
                error: 'Humidímetro no conectado',
                mensaje: 'Conecte el humidímetro primero'
            });
        }

        const result = await serialManager.calibrate();
        
        res.json({
            exitoso: true,
            datos: result,
            mensaje: 'Calibración iniciada exitosamente'
        });
        
    } catch (error) {
        console.error('ERROR: Error calibrando:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al calibrar humidímetro'
        });
    }
});

// API - Reset humidímetro
app.post('/api/reset', async (req, res) => {
    try {
        if (!serialManager.isConnected()) {
            return res.status(400).json({
                exitoso: false,
                error: 'Humidímetro no conectado',
                mensaje: 'Conecte el humidímetro primero'
            });
        }

        const result = await serialManager.reset();
        
        res.json({
            exitoso: true,
            datos: result,
            mensaje: 'Reset ejecutado exitosamente'
        });
        
    } catch (error) {
        console.error('ERROR: Error reseteando:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al resetear humidímetro'
        });
    }
});

// =============================================================================
// RUTAS GET - MISMAS FUNCIONALIDADES QUE POST
// =============================================================================

// GET - Obtener peso
app.get('/api/peso', async (req, res) => {
    try {
        if (!serialManager.isConnected()) {
            return res.status(400).json({
                exitoso: false,
                error: 'Báscula no conectada',
                mensaje: 'Conecte la báscula primero'
            });
        }

        const status = serialManager.getStatus();
        
        if (status.scaleStatus === 'WAITING_DATA') {
            return res.json({
                exitoso: true,
                datos: {
                    peso: null,
                    unidad: 'kg',
                    estado: 'WAITING_DATA',
                    timestamp: new Date().toISOString(),
                    ip_cliente: req.ip
                },
                mensaje: 'Esperando datos de la báscula'
            });
        }

        const lastWeight = serialManager.getLastWeight();
        
        if (!lastWeight || lastWeight.weight === null || lastWeight.weight === undefined) {
            try {
                const freshWeight = await serialManager.requestWeight();
                
                if (freshWeight && freshWeight.weight !== null && freshWeight.weight !== undefined) {
                    // Solo guardar en BD si la llamada es externa (no desde el frontend interno)
                    const referer = req.get('Referer') || req.get('referer') || '';
                    const isInternalCall = referer.includes('localhost:3100') || 
                                         referer.includes('127.0.0.1:3100') || 
                                         referer.includes(`${IP_LOCAL}:3100`);
                    
                    let lecturaId = null;
                    if (!isInternalCall) {
                        try {
                            lecturaId = await db.saveReading(
                                freshWeight.weight, 
                                null, 
                                req.get('User-Agent'), 
                                freshWeight.tipoGrano || 'No especificado'
                            );
                            console.log(`[GET EXTERNO] Peso guardado automáticamente: ${freshWeight.weight} kg - Grano: ${freshWeight.tipoGrano || 'No especificado'} (ID: ${lecturaId})`);
                        } catch (dbError) {
                            console.error('ERROR: Error guardando peso (GET externo):', dbError);
                        }
                    } else {
                        console.log(`[GET INTERNO] Peso consultado (no almacenado): ${freshWeight.weight} kg`);
                    }
                    
                    return res.json({
                        exitoso: true,
                        datos: {
                            peso: freshWeight.weight,
                            unidad: freshWeight.unit || 'kg',
                            estado: 'CONNECTED',
                            timestamp: freshWeight.timestamp || new Date().toISOString(),
                            id_lectura: lecturaId,
                            ip_cliente: req.ip
                        },
                        mensaje: lecturaId ? 'Peso obtenido y guardado exitosamente' : 'Peso obtenido exitosamente'
                    });
                } else {
                    return res.status(404).json({
                        exitoso: false,
                        error: 'No hay lecturas disponibles',
                        mensaje: 'No se han recibido datos de peso'
                    });
                }
            } catch (error) {
                console.warn('ADVERTENCIA: Error solicitando peso fresco (GET):', error.message);
                return res.status(503).json({
                    exitoso: false,
                    error: 'Error de comunicación',
                    mensaje: 'No se han recibido datos de peso'
                });
            }
        }

        // Solo guardar en BD si la llamada es externa (no desde el frontend interno) - GET
        const referer = req.get('Referer') || req.get('referer') || '';
        const isInternalCall = referer.includes('localhost:3100') || referer.includes('127.0.0.1:3100');
        
        let lecturaId = null;
        if (!isInternalCall) {
            try {
                lecturaId = await db.saveReading(
                    lastWeight.weight, 
                    null, 
                    req.get('User-Agent'), 
                    lastWeight.tipoGrano || 'No especificado'
                );
                console.log(`[GET EXTERNO] Peso guardado automáticamente: ${lastWeight.weight} kg - Grano: ${lastWeight.tipoGrano || 'No especificado'} (ID: ${lecturaId})`);
            } catch (dbError) {
                console.error('ERROR: Error guardando peso (GET externo):', dbError);
            }
        } else {
            console.log(`[GET INTERNO] Peso consultado (no almacenado): ${lastWeight.weight} kg`);
        }
        
        res.json({
            exitoso: true,
            datos: {
                peso: lastWeight.weight,
                unidad: lastWeight.unit || 'kg',
                estado: lastWeight.status || 'CONNECTED',
                timestamp: lastWeight.timestamp || new Date().toISOString(),
                id_lectura: lecturaId,
                ip_cliente: req.ip
            },
            mensaje: lecturaId ? 'Peso obtenido y guardado exitosamente' : 'Peso obtenido exitosamente'
        });
        
    } catch (error) {
        console.error('ERROR: Error obteniendo peso:', error);
        res.status(500).json({
            exitoso: false,
            error: 'Error interno del servidor',
            mensaje: 'No se pudo obtener el peso'
        });
    }
});

// GET - Estado del sistema
app.get('/api/estado', async (req, res) => {
    try {
        const conectado = serialManager.isConnected();
        const ultimoPeso = serialManager.getLastWeight();
        const configActual = serialManager.getConfig();
        
        const estado = {
            conectado: conectado,
            puerto: configActual.port || 'No configurado',
            velocidad: configActual.baudRate || 9600,
            ultima_lectura: ultimoPeso ? {
                peso: ultimoPeso.weight,
                unidad: ultimoPeso.unit || 'kg',
                timestamp: ultimoPeso.timestamp,
                estado: ultimoPeso.status
            } : null,
            servidor: {
                tiempo_funcionamiento: process.uptime(),
                memoria_usada: process.memoryUsage(),
                fecha_consulta: new Date().toISOString()
            }
        };
        
        res.json({
            exitoso: true,
            datos: estado,
            mensaje: 'Estado obtenido exitosamente'
        });
        
    } catch (error) {
        console.error('ERROR: Error obteniendo estado:', error);
        res.status(500).json({
            exitoso: false,
            error: 'Error interno del servidor',
            mensaje: 'No se pudo obtener el estado'
        });
    }
});

// GET - Conectar báscula
app.get('/api/conectar', async (req, res) => {
    try {
        await serialManager.connect();
        res.json({
            exitoso: true,
            mensaje: 'Báscula conectada exitosamente'
        });
    } catch (error) {
        console.error('ERROR: Error al conectar:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al conectar la báscula'
        });
    }
});

// GET - Desconectar báscula
app.get('/api/desconectar', async (req, res) => {
    try {
        await serialManager.disconnect();
        res.json({
            exitoso: true,
            mensaje: 'Humidímetro desconectado exitosamente'
        });
    } catch (error) {
        console.error('ERROR: Error al desconectar:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al desconectar el humidímetro'
        });
    }
});

// GET - Obtener humedad
app.get('/api/humedad', async (req, res) => {
    try {
        if (!serialManager.isConnected()) {
            return res.status(400).json({
                exitoso: false,
                error: 'Humidímetro no conectado',
                mensaje: 'Conecte el humidímetro primero'
            });
        }

        const status = serialManager.getStatus();
        
        if (status.scaleStatus === 'WAITING_DATA') {
            return res.json({
                exitoso: true,
                datos: {
                    humedad: null,
                    unidad: '%',
                    estado: 'WAITING_DATA',
                    timestamp: new Date().toISOString(),
                    ip_cliente: req.ip
                },
                mensaje: 'Esperando datos del humidímetro'
            });
        }

        const lastReading = serialManager.getStatus().lastReading;
        
        if (!lastReading || lastReading.humidity === null || lastReading.humidity === undefined) {
            try {
                const freshReading = await serialManager.requestHumidity();
                
                if (freshReading && freshReading.humidity !== null && freshReading.humidity !== undefined) {
                    // Solo guardar en BD si la llamada es externa (no desde el frontend interno)
                    const referer = req.get('Referer') || req.get('referer') || '';
                    const userAgent = req.get('User-Agent') || '';
                    const isInternalCall = referer.includes('localhost:3100') || 
                                         referer.includes('127.0.0.1:3100') || 
                                         referer.includes(`${IP_LOCAL}:3100`);
                    
                    console.log(`[DEBUG] GET /api/humedad:`);
                    console.log(`   - IP: ${req.ip}`);
                    console.log(`   - Referer: ${referer}`);
                    console.log(`   - User-Agent: ${userAgent}`);
                    console.log(`   - isInternalCall: ${isInternalCall}`);
                    
                    let lecturaId = null;
                    if (!isInternalCall) {
                        try {
                            lecturaId = await db.saveReading(freshReading.humidity, null, req.get('User-Agent'), freshReading.tipoGrano || 'No especificado');
                            console.log(`[GET EXTERNO] Humedad guardada automáticamente: ${freshReading.humidity}% - Grano: ${freshReading.tipoGrano || 'No especificado'} (ID: ${lecturaId})`);
                        } catch (dbError) {
                            console.error('ERROR: Error guardando humedad (GET externo):', dbError);
                        }
                    } else {
                        console.log(`[GET INTERNO] Humedad consultada (no almacenada): ${freshReading.humidity}%`);
                    }
                    
                    return res.json({
                        exitoso: true,
                        datos: {
                            humedad: freshReading.humidity,
                            tipoGrano: freshReading.tipoGrano || 'No especificado',
                            unidad: freshReading.unit || '%',
                            estado: freshReading.status || 'ESTABLE',
                            timestamp: freshReading.timestamp || new Date().toISOString(),
                            ip_cliente: req.ip,
                            lectura_id: lecturaId,
                            raw: freshReading.raw
                        },
                        mensaje: 'Humedad obtenida exitosamente'
                    });
                } else {
                    return res.status(500).json({
                        exitoso: false,
                        error: 'No se pudo obtener humedad válida',
                        mensaje: 'El humidímetro no devolvió datos válidos'
                    });
                }
            } catch (requestError) {
                console.error('ERROR: Error solicitando humedad:', requestError);
                return res.status(500).json({
                    exitoso: false,
                    error: requestError.message,
                    mensaje: 'Error al solicitar humedad al humidímetro'
                });
            }
        } else {
            // Solo guardar en BD si la llamada es externa
            const referer = req.get('Referer') || req.get('referer') || '';
            const userAgent = req.get('User-Agent') || '';
            const isInternalCall = referer.includes('localhost:3100') || 
                                 referer.includes('127.0.0.1:3100') || 
                                 referer.includes(`${IP_LOCAL}:3100`);
            
            console.log(`[DEBUG] GET /api/humedad (última lectura):`);
            console.log(`   - IP: ${req.ip}`);
            console.log(`   - Referer: ${referer}`);
            console.log(`   - User-Agent: ${userAgent}`);
            console.log(`   - isInternalCall: ${isInternalCall}`);
            
            let lecturaId = null;
            if (!isInternalCall) {
                try {
                    lecturaId = await db.saveReading(lastReading.humidity, null, req.get('User-Agent'), lastReading.tipoGrano || 'No especificado');
                    console.log(`[GET EXTERNO] Humedad guardada automáticamente: ${lastReading.humidity}% - Grano: ${lastReading.tipoGrano || 'No especificado'} (ID: ${lecturaId})`);
                } catch (dbError) {
                    console.error('ERROR: Error guardando humedad (GET externo):', dbError);
                }
            } else {
                console.log(`[GET INTERNO] Humedad consultada (no almacenada): ${lastReading.humidity}%`);
            }
            
            return res.json({
                exitoso: true,
                datos: {
                    humedad: lastReading.humidity,
                    tipoGrano: lastReading.tipoGrano || 'No especificado',
                    unidad: lastReading.unit || '%',
                    estado: lastReading.status || 'ESTABLE',
                    timestamp: lastReading.timestamp || new Date().toISOString(),
                    ip_cliente: req.ip,
                    lectura_id: lecturaId,
                    raw: lastReading.raw
                },
                mensaje: 'Humedad obtenida exitosamente'
            });
        }
    } catch (error) {
        console.error('ERROR: Error general obteniendo humedad:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error interno del servidor al obtener humedad'
        });
    }
});

// GET - Obtener configuración
app.get('/api/obtener-configuracion', async (req, res) => {
    try {
        const config = await db.getConfig();
        res.json({
            exitoso: true,
            datos: config,
            mensaje: 'Configuración obtenida exitosamente'
        });
    } catch (error) {
        console.error('ERROR: Error obteniendo configuración:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al obtener configuración'
        });
    }
});

// GET - Estadísticas
app.get('/api/estadisticas', async (req, res) => {
    try {
        const estadisticas = await db.getStatistics();
        res.json({
            exitoso: true,
            datos: estadisticas,
            mensaje: 'Estadísticas obtenidas exitosamente'
        });
    } catch (error) {
        console.error('ERROR: Error obteniendo estadísticas:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al obtener estadísticas'
        });
    }
});

// GET - Historial (con parámetros de query)
app.get('/api/historial', async (req, res) => {
    try {
        const limite = parseInt(req.query.limite) || 100;
        const lecturas = await db.getReadings(limite);
        
        res.json({
            exitoso: true,
            datos: lecturas,
            mensaje: 'Historial obtenido exitosamente'
        });
    } catch (error) {
        console.error('ERROR: Error obteniendo historial:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error al obtener historial'
        });
    }
});

// =============================================================================
// API: TIPOS DE GRANO
// =============================================================================

app.get('/api/tipos-grano', async (req, res) => {
    try {
        const tiposGrano = [
            { id: 1, codigo: 'G1', nombre: 'TRIGO' },
            { id: 2, codigo: 'G2', nombre: 'MAIZ' },
            { id: 3, codigo: 'G3', nombre: 'SOJA' },
            { id: 4, codigo: 'G4', nombre: 'ARROZ' },
            { id: 5, codigo: 'G5', nombre: 'CEBADA' },
            { id: 6, codigo: 'G6', nombre: 'AVENA' },
            { id: 7, codigo: 'G7', nombre: 'GIRASOL' },
            { id: 8, codigo: 'G8', nombre: 'SORGO' },
            { id: 9, codigo: 'OTROS', nombre: 'OTROS' }
        ];

        res.json({
            exitoso: true,
            datos: tiposGrano,
            mensaje: 'Tipos de grano obtenidos exitosamente'
        });

    } catch (error) {
        console.error('ERROR: Error obteniendo tipos de grano:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error interno del servidor'
        });
    }
});

// API para obtener estadísticas por tipo de grano
app.get('/api/estadisticas-grano', async (req, res) => {
    try {
        const sql = `
            SELECT 
                tipo_grano,
                COUNT(*) as total_lecturas,
                AVG(peso_obtenido) as humedad_promedio,
                MIN(peso_obtenido) as humedad_minima,
                MAX(peso_obtenido) as humedad_maxima,
                MIN(timestamp) as primera_lectura,
                MAX(timestamp) as ultima_lectura
            FROM peticiones_api 
            WHERE peso_obtenido IS NOT NULL AND tipo_grano IS NOT NULL
            GROUP BY tipo_grano
            ORDER BY total_lecturas DESC
        `;

        db.db.all(sql, [], (err, rows) => {
            if (err) {
                console.error('ERROR: Error obteniendo estadísticas por grano:', err);
                res.status(500).json({
                    exitoso: false,
                    error: err.message,
                    mensaje: 'Error consultando estadísticas por grano'
                });
            } else {
                res.json({
                    exitoso: true,
                    datos: rows,
                    mensaje: 'Estadísticas por tipo de grano obtenidas exitosamente'
                });
            }
        });

    } catch (error) {
        console.error('ERROR: Error obteniendo estadísticas por grano:', error);
        res.status(500).json({
            exitoso: false,
            error: error.message,
            mensaje: 'Error interno del servidor'
        });
    }
});

// =============================================================================
// RUTAS ESTÁTICAS PARA ARCHIVOS EXPORTADOS
// =============================================================================

app.use('/exports', express.static(path.join(__dirname, 'exports')));

// =============================================================================
// MANEJO DE ERRORES 404
// =============================================================================

app.use((req, res) => {
    res.status(404).json({
        exitoso: false,
        error: 'Endpoint no encontrado',
        mensaje: `La ruta ${req.originalUrl} no existe`
    });
});

// =============================================================================
// INICIAR SERVIDOR
// =============================================================================

async function iniciarServidor() {
    try {
        // Inicializar base de datos
        await db.initialize();
        console.log('Base de datos inicializada correctamente');
        
        // Cargar configuración
        await cargarConfiguracion();
        
        // Iniciar servidor
        app.listen(PORT, () => {
            console.log(`Servidor iniciado en puerto ${PORT}`);
            console.log(`URL del sistema: http://localhost:${PORT}`);
            console.log(`Sistema de humidímetro en español`);
            console.log(`APIs disponibles en: /api/*`);
        });
        
    } catch (error) {
        console.error('ERROR: Error iniciando servidor:', error);
        process.exit(1);
    }
}

// Iniciar la aplicación
iniciarServidor();

module.exports = app;
