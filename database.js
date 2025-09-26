const sqlite3 = require('sqlite3').verbose();
const path = require('path');

class Database {
    constructor() {
        this.db = null;
        this.dbPath = path.join(__dirname, 'humidimetro.db');
    }

    async initialize() {
        return new Promise((resolve, reject) => {
            this.db = new sqlite3.Database(this.dbPath, (err) => {
                if (err) {
                    console.error('Error al conectar con la base de datos:', err);
                    reject(err);
                } else {
                    console.log('Conectado a la base de datos SQLite');
                    this.createTables().then(resolve).catch(reject);
                }
            });
        });
    }

    async createTables() {
        return new Promise((resolve, reject) => {
            const createReadingsTable = `
                CREATE TABLE IF NOT EXISTS readings (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    humedad REAL NOT NULL,
                    unit TEXT DEFAULT '%',
                    tipo_grano TEXT DEFAULT 'No especificado',
                    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                    user_agent TEXT
                )
            `;

            const createConfigTable = `
                CREATE TABLE IF NOT EXISTS configuracion (
                    id INTEGER PRIMARY KEY,
                    puerto TEXT,
                    velocidad INTEGER,
                    bits_datos INTEGER,
                    bits_parada INTEGER,
                    paridad TEXT,
                    intervalo_actualizacion INTEGER DEFAULT 2,
                    idioma TEXT DEFAULT 'es',
                    creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
                    actualizado_en DATETIME DEFAULT CURRENT_TIMESTAMP
                )
            `;

            const createApiRequestsTable = `
                CREATE TABLE IF NOT EXISTS peticiones_api (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    endpoint TEXT NOT NULL,
                    metodo TEXT NOT NULL,
                    user_agent TEXT,
                    humedad_obtenida REAL,
                    tipo_grano TEXT DEFAULT 'No especificado',
                    estado_respuesta TEXT,
                    tiempo_respuesta INTEGER,
                    exitosa BOOLEAN DEFAULT 0,
                    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
                    datos_respuesta TEXT
                )
            `;

            const createExportsTable = `
                CREATE TABLE IF NOT EXISTS exportaciones (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    tipo TEXT NOT NULL,
                    nombre_archivo TEXT,
                    fecha_inicio DATE,
                    fecha_fin DATE,
                    total_registros INTEGER,
                    creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
                    ruta_archivo TEXT
                )
            `;

            // Crear las tablas en secuencia
            this.db.run(createReadingsTable, (err) => {
                if (err) {
                    reject(err);
                } else {
                    this.db.run(createConfigTable, (err) => {
                        if (err) {
                            reject(err);
                        } else {
                            this.db.run(createApiRequestsTable, (err) => {
                                if (err) {
                                    reject(err);
                                } else {
                                    this.db.run(createExportsTable, (err) => {
                                        if (err) {
                                            reject(err);
                                        } else {
                                            console.log('Tablas creadas exitosamente');
                                            // Ejecutar migraciones después de crear las tablas
                                            this.runMigrations().then(() => {
                                                this.insertDefaultConfig().then(resolve).catch(reject);
                                            }).catch(reject);
                                        }
                                    });
                                }
                            });
                        }
                    });
                }
            });
        });
    }

    async runMigrations() {
        return new Promise((resolve, reject) => {
            // Migración 1: Agregar columna tipo_grano a readings si no existe
            this.db.run(`
                ALTER TABLE readings ADD COLUMN tipo_grano TEXT DEFAULT 'No especificado'
            `, (err) => {
                if (err && !err.message.includes('duplicate column name')) {
                    console.log('Columna tipo_grano ya existe en readings o error:', err.message);
                }
                
                // Migración 2: Agregar columna tipo_grano a peticiones_api si no existe
                this.db.run(`
                    ALTER TABLE peticiones_api ADD COLUMN tipo_grano TEXT DEFAULT 'No especificado'
                `, (err) => {
                    if (err && !err.message.includes('duplicate column name')) {
                        console.log('Columna tipo_grano ya existe en peticiones_api o error:', err.message);
                    }
                    
                    // Migración 3: Renombrar weight a humedad y corregir unidades
                    this.migrateWeightToHumedad().then(() => {
                        // Limpiar tablas residuales de migraciones anteriores
                        return this.cleanupMigrationTables();
                    }).then(() => {
                        console.log('Migraciones de base de datos completadas');
                        resolve();
                    }).catch(reject);
                });
            });
        });
    }

    async migrateWeightToHumedad() {
        // MIGRACIÓN COMPLETADA - No hacer nada
        console.log('Migración ya completada anteriormente - saltando proceso');
        return Promise.resolve();
    }

    // Limpiar tablas residuales de migración
    async cleanupMigrationTables() {
        return new Promise((resolve) => {
            this.db.run(`DROP TABLE IF EXISTS readings_new`, (err) => {
                if (!err) console.log('Tabla residual readings_new eliminada');
            });
            
            this.db.run(`DROP TABLE IF EXISTS peticiones_api_new`, (err) => {
                if (!err) console.log('Tabla residual peticiones_api_new eliminada');
            });
            
            this.db.run(`DROP TABLE IF EXISTS readings_old`, (err) => {
                if (!err) console.log('Tabla residual readings_old eliminada');
            });
            
            this.db.run(`DROP TABLE IF EXISTS peticiones_api_old`, (err) => {
                if (!err) console.log('Tabla residual peticiones_api_old eliminada');
                resolve();
            });
        });
    }

    async saveReading(humedad, ipAddress = null, userAgent = null, tipoGrano = 'No especificado') {
        return new Promise((resolve, reject) => {
            const sql = `
                INSERT INTO readings (humedad, unit, tipo_grano, user_agent)
                VALUES (?, ?, ?, ?)
            `;
            
            this.db.run(sql, [humedad, '%', tipoGrano, userAgent], function(err) {
                if (err) {
                    console.error('Error al guardar lectura:', err);
                    reject(err);
                } else {
                    console.log(`Lectura guardada con ID: ${this.lastID}`);
                    resolve(this.lastID);
                }
            });
        });
    }

    async getReadings(limit = 100) {
        return new Promise((resolve, reject) => {
            const sql = `
                SELECT id, humedad, unit, tipo_grano, timestamp
                FROM readings
                ORDER BY timestamp DESC
                LIMIT ?
            `;
            
            this.db.all(sql, [limit], (err, rows) => {
                if (err) {
                    console.error('Error al obtener lecturas:', err);
                    reject(err);
                } else {
                    resolve(rows);
                }
            });
        });
    }

    async getReadingById(id) {
        return new Promise((resolve, reject) => {
            const sql = `
                SELECT * FROM readings WHERE id = ?
            `;
            
            this.db.get(sql, [id], (err, row) => {
                if (err) {
                    reject(err);
                } else {
                    resolve(row);
                }
            });
        });
    }

    async getStatistics() {
        return new Promise((resolve, reject) => {
            const sql = `
                SELECT 
                    COUNT(*) as total_readings,
                    AVG(humedad) as average_humidity,
                    MIN(humedad) as min_humidity,
                    MAX(humedad) as max_humidity,
                    MIN(timestamp) as first_reading,
                    MAX(timestamp) as last_reading
                FROM readings
            `;
            
            this.db.get(sql, [], (err, row) => {
                if (err) {
                    reject(err);
                } else {
                    resolve(row);
                }
            });
        });
    }

    async saveConfig(config) {
        return new Promise((resolve, reject) => {
            const sql = `
                INSERT OR REPLACE INTO configuracion 
                (id, puerto, velocidad, bits_datos, bits_parada, paridad, intervalo_actualizacion, idioma, actualizado_en)
                VALUES (1, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            `;
            
            this.db.run(sql, [
                config.puerto || config.port,
                config.velocidad || config.baudRate,
                config.bits_datos || config.dataBits,
                config.bits_parada || config.stopBits,
                config.paridad || config.parity,
                config.intervalo_actualizacion || 2,
                config.idioma || 'es'
            ], function(err) {
                if (err) {
                    reject(err);
                } else {
                    resolve(this.lastID);
                }
            });
        });
    }

    async getConfig() {
        return new Promise((resolve, reject) => {
            const sql = `SELECT * FROM configuracion WHERE id = 1`;
            
            this.db.get(sql, [], (err, row) => {
                if (err) {
                    reject(err);
                } else {
                    resolve(row);
                }
            });
        });
    }

    async insertDefaultConfig() {
        return new Promise((resolve, reject) => {
            this.getConfig().then(config => {
                if (!config) {
                    // Insertar configuración por defecto
                    const defaultConfig = {
                        puerto: '',
                        velocidad: 9600,
                        bits_datos: 8,
                        bits_parada: 1,
                        paridad: 'none',
                        intervalo_actualizacion: 2,
                        idioma: 'es'
                    };
                    
                    this.saveConfig(defaultConfig).then(() => {
                        console.log('Configuración por defecto creada');
                        resolve();
                    }).catch(reject);
                } else {
                    resolve();
                }
            }).catch(reject);
        });
    }

    // Métodos para peticiones API
    async saveApiRequest(requestData) {
        return new Promise((resolve, reject) => {
            const sql = `
                INSERT INTO peticiones_api 
                (endpoint, metodo, user_agent, humedad_obtenida, tipo_grano, estado_respuesta, tiempo_respuesta, exitosa, datos_respuesta)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            `;
            
            this.db.run(sql, [
                requestData.endpoint,
                requestData.metodo,
                requestData.user_agent,
                requestData.humedad_obtenida,
                requestData.tipo_grano || 'No especificado',
                requestData.estado_respuesta,
                requestData.tiempo_respuesta,
                requestData.exitosa ? 1 : 0,
                JSON.stringify(requestData.datos_respuesta)
            ], function(err) {
                if (err) {
                    console.error('Error al guardar petición API:', err);
                    reject(err);
                } else {
                    resolve(this.lastID);
                }
            });
        });
    }

    async getApiStatistics() {
        return new Promise((resolve, reject) => {
            const sql = `
                SELECT 
                    COUNT(*) as total_peticiones,
                    COUNT(CASE WHEN exitosa = 1 THEN 1 END) as peticiones_exitosas,
                    COUNT(CASE WHEN exitosa = 0 THEN 1 END) as peticiones_fallidas,
                    COUNT(DISTINCT ip_cliente) as clientes_unicos,
                    AVG(tiempo_respuesta) as tiempo_promedio_respuesta,
                    MIN(timestamp) as primera_peticion,
                    MAX(timestamp) as ultima_peticion,
                    endpoint,
                    COUNT(*) as total_por_endpoint
                FROM peticiones_api
                GROUP BY endpoint
                ORDER BY total_por_endpoint DESC
            `;
            
            this.db.all(sql, [], (err, rows) => {
                if (err) {
                    reject(err);
                } else {
                    resolve(rows);
                }
            });
        });
    }

    async getHumedadHistory(fechaInicio = null, fechaFin = null, limit = 1000) {
        return new Promise((resolve, reject) => {
            let sql = `
                SELECT humedad_obtenida as humedad, tipo_grano, timestamp
                FROM peticiones_api 
                WHERE humedad_obtenida IS NOT NULL
            `;
            let params = [];
            
            if (fechaInicio) {
                sql += ` AND timestamp >= ?`;
                params.push(fechaInicio);
            }
            
            if (fechaFin) {
                sql += ` AND timestamp <= ?`;
                params.push(fechaFin);
            }
            
            sql += ` ORDER BY timestamp DESC LIMIT ?`;
            params.push(limit);
            
            this.db.all(sql, params, (err, rows) => {
                if (err) {
                    reject(err);
                } else {
                    resolve(rows);
                }
            });
        });
    }

    async saveExport(exportData) {
        return new Promise((resolve, reject) => {
            const sql = `
                INSERT INTO exportaciones 
                (tipo, nombre_archivo, fecha_inicio, fecha_fin, total_registros, ruta_archivo)
                VALUES (?, ?, ?, ?, ?, ?)
            `;
            
            this.db.run(sql, [
                exportData.tipo,
                exportData.nombre_archivo,
                exportData.fecha_inicio,
                exportData.fecha_fin,
                exportData.total_registros,
                exportData.ruta_archivo
            ], function(err) {
                if (err) {
                    reject(err);
                } else {
                    resolve(this.lastID);
                }
            });
        });
    }

    close() {
        if (this.db) {
            this.db.close((err) => {
                if (err) {
                    console.error('Error al cerrar la base de datos:', err);
                } else {
                    console.log('Conexión a la base de datos cerrada');
                }
            });
        }
    }
}

module.exports = Database;
