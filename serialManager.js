const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');

class SerialManager {
    constructor() {
        this.port = null;
        this.parser = null;
        this.config = {
            port: '',
            baudRate: 9600,
            dataBits: 8,
            stopBits: 1,
            parity: 'none'
        };
        this.status = {
            connected: false,
            error: null,
            lastData: null,
            lastReading: null,
            lastWeight: null,
            humidityUnit: '%',
            weightUnit: '%',
            scaleStatus: 'WAITING_DATA',
            lastGrainType: 'No especificado'  // Recordar último tipo de grano detectado
        };
        this.dataCallback = null;
        this.statusCallback = null;
        
        this.commands = {
            REQUEST_HUMIDITY: '\r',
            REQUEST_STATUS: 'S\r',
            CALIBRATE: 'C\r',
            RESET: 'R\r'
        };
        
        this.responseTimeout = 2000;
        this.pendingRequests = new Map();
    }

    async configure(newConfig) {
        if (this.port && this.port.isOpen) {
            await this.disconnect();
        }
        this.config = { ...this.config, ...newConfig };
        console.log('Configuración del sistema actualizada:', this.config);
    }

    async connect() {
        try {
            if (this.port && this.port.isOpen) {
                throw new Error('Puerto ya está conectado');
            }

            if (!this.config.port) {
                throw new Error('Puerto no configurado');
            }

            this.port = new SerialPort({
                path: this.config.port,
                baudRate: this.config.baudRate,
                dataBits: this.config.dataBits,
                stopBits: this.config.stopBits,
                parity: this.config.parity,
                autoOpen: false
            });

            this.parser = this.port.pipe(new ReadlineParser({ 
                delimiter: '\r\n',
                encoding: 'ascii'
            }));

            this.port.on('open', () => {
                console.log(`Puerto ${this.config.port} conectado correctamente`);
                this.status.connected = true;
                this.status.error = null;
                this.status.scaleStatus = 'WAITING_DATA';
                this.notifyStatusChange();
            });

            this.port.on('error', (err) => {
                console.error('ERROR: Error en puerto serie:', err);
                this.status.connected = false;
                this.status.error = err.message;
                this.status.scaleStatus = 'ERROR';
                this.notifyStatusChange();
            });

            this.port.on('close', () => {
                console.log('🔌 Puerto desconectado');
                this.status.connected = false;
                this.status.scaleStatus = 'DISCONNECTED';
                this.notifyStatusChange();
            });

            this.parser.on('data', (data) => {
                this.processHumidityData(data);
            });

            await new Promise((resolve, reject) => {
                this.port.open((err) => {
                    if (err) reject(err);
                    else resolve();
                });
            });

        } catch (error) {
            console.error('ERROR: Error al conectar:', error);
            this.status.connected = false;
            this.status.error = error.message;
            this.status.scaleStatus = 'ERROR';
            this.notifyStatusChange();
            throw error;
        }
    }

    async disconnect() {
        try {
            if (this.port && this.port.isOpen) {
                await new Promise((resolve, reject) => {
                    this.port.close((err) => {
                        if (err) reject(err);
                        else resolve();
                    });
                });
            }
            this.port = null;
            this.parser = null;
            this.status.connected = false;
            this.status.error = null;
            this.status.scaleStatus = 'DISCONNECTED';
            this.status.lastWeight = null;
            this.status.lastData = null;
            this.status.lastReading = null;
            this.notifyStatusChange();
        } catch (error) {
            console.error('ERROR: Error al desconectar:', error);
            throw error;
        }
    }

    processHumidityData(rawData) {
        try {
            const data = rawData.toString().trim();
            console.log('Datos RAW recibidos:', data);
            
            this.status.lastData = data;
            
            if (this.status.scaleStatus === 'WAITING_DATA') {
                this.status.scaleStatus = 'CONNECTED';
                console.log('Primera lectura de datos recibida correctamente');
                this.notifyStatusChange();
            }
            
            let humidity = null;
            let tipoGrano = 'No especificado';
            
            // Patrones para extraer tipo de grano de la trama
            // Formato real Tesma Plus 2: caracteres especiales + tipo grano, luego valor numérico
            const grainPatterns = [
                // Patrón para caracteres especiales + tipo de grano (formato real Tesma Plus 2)
                /[♥☻♦♣♠•◘♪♫☼►◄↕‼¶§▬↨↑↓→←∟↔▲▼\x01-\x1F\x7F-\xFF]*([A-Z]{3,})/i,
                // Patrones originales para compatibilidad
                /([A-Z]{2,})\s*[:\s]*([0-9]+\.?[0-9]*)\s*%/i,  // MAIZ 14.5%
                /G([0-9]+)\s*[:\s]*([0-9]+\.?[0-9]*)\s*%/i,    // G1 14.5%
                /([A-Z]{2,})\s*([0-9]+\.?[0-9]*)\s*,/i,        // MAIZ 14.5,
                /TIPO\s*([A-Z0-9]+)\s*([0-9]+\.?[0-9]*)/i      // TIPO MAIZ 14.5
            ];
            
            // Buscar tipo de grano en la trama
            let grainDetected = false;
            for (const pattern of grainPatterns) {
                const match = data.match(pattern);
                if (match) {
                    console.log(`[DEBUG] Patrón encontrado:`, match);
                    
                    // Primer patrón: caracteres especiales + tipo grano (solo detecta grano, no humedad)
                    if (pattern === grainPatterns[0]) {
                        tipoGrano = match[1].toUpperCase();
                        this.status.lastGrainType = tipoGrano;
                        grainDetected = true;
                        console.log(`[GRANO DETECTADO] Tipo: ${tipoGrano}`);
                        // No extraer humedad de este patrón, solo el tipo de grano
                        break;
                    }
                    
                    // Otros patrones: extraen tanto grano como humedad
                    if (match[1].startsWith('G')) {
                        // Si es G1, G2, etc., convertir a nombres de granos comunes
                        const grainMap = {
                            '1': 'TRIGO',
                            '2': 'MAIZ',
                            '3': 'SOJA',
                            '4': 'ARROZ',
                            '5': 'CEBADA',
                            '6': 'AVENA',
                            '7': 'GIRASOL',
                            '8': 'SORGO'
                        };
                        tipoGrano = grainMap[match[1].substring(1)] || `GRANO_${match[1].substring(1)}`;
                    } else {
                        tipoGrano = match[1].toUpperCase();
                    }
                    this.status.lastGrainType = tipoGrano;
                    humidity = parseFloat(match[2]);
                    grainDetected = true;
                    break;
                }
            }
            
            // Si no se detectó grano en esta trama, usar el último conocido
            if (!grainDetected && this.status.lastGrainType !== 'No especificado') {
                tipoGrano = this.status.lastGrainType;
                console.log(`[GRANO REUTILIZADO] Usando tipo anterior: ${tipoGrano}`);
            }
            
            // Si no se encontró tipo de grano, usar patrones existentes para humedad
            if (humidity === null) {
                const commaPattern = data.match(/([0-9]+\.?[0-9]*)\s*,\s*([0-9]+\.?[0-9]*)/);
                if (commaPattern) {
                    humidity = parseFloat(commaPattern[1]);
                    // Segundo valor ignorado (era temperatura)
                } else {
                    const humidityMatch = data.match(/(?:H[:\s]*)?([0-9]+\.?[0-9]*)\s*%?/i);
                    
                    if (humidityMatch) {
                        humidity = parseFloat(humidityMatch[1]);
                    }
                    
                    if (humidity === null) {
                        const numberMatch = data.match(/([0-9]+\.?[0-9]*)/);
                        if (numberMatch) {
                            humidity = parseFloat(numberMatch[1]);
                        }
                    }
                }
            }
            
            if (humidity !== null && !isNaN(humidity)) {
                this.status.lastReading = {
                    humidity: humidity,
                    tipoGrano: tipoGrano,
                    unit: '%',
                    status: this.determineHumidityStatus(humidity),
                    timestamp: new Date().toISOString(),
                    raw: data
                };
                
                console.log(`[HUMEDAD DETECTADA] Humedad: ${humidity}% - Grano: ${tipoGrano}`);
                console.log(`[DEBUG] lastReading guardado:`, this.status.lastReading);
                
                if (this.pendingRequests.has('humidity')) {
                    const request = this.pendingRequests.get('humidity');
                    clearTimeout(request.timeout);
                    request.resolve(this.status.lastReading);
                    this.pendingRequests.delete('humidity');
                }
                
                this.status.lastWeight = humidity;
                this.status.weightUnit = '%';
                
                if (this.dataCallback) {
                    this.dataCallback({
                        raw: data,
                        humidity: humidity,
                        tipoGrano: tipoGrano,
                        weight: humidity,
                        unit: '%',
                        status: this.status.lastReading.status,
                        protocol: 'TESMA_PLUS_2'
                    });
                }
                
                this.notifyStatusChange();
                return;
            }
            
            console.log(`📡 Mensaje: ${data}`);
            this.status.scaleStatus = 'ESTABLE';
            this.notifyStatusChange();
            
        } catch (error) {
            console.error('ERROR: Error procesando datos:', error);
            this.status.scaleStatus = 'PROCESSING_ERROR';
            this.notifyStatusChange();
        }
    }

    determineHumidityStatus(humidity) {
        if (humidity < 0 || humidity > 100) return 'ERROR';
        return 'ESTABLE';
    }

    async sendCommand(command) {
        if (!this.port || !this.port.isOpen) {
            throw new Error('Puerto no está conectado');
        }

        return new Promise((resolve, reject) => {
            this.port.write(command, (err) => {
                if (err) reject(err);
                else {
                    console.log('📤 Comando enviado:', command.trim());
                    resolve();
                }
            });
        });
    }

    async requestHumidity() {
        try {
            if (!this.isConnected()) {
                throw new Error('Humidímetro no conectado');
            }
            
            const humidityPromise = new Promise((resolve, reject) => {
                const timeout = setTimeout(() => {
                    this.pendingRequests.delete('humidity');
                    reject(new Error('Timeout esperando respuesta'));
                }, this.responseTimeout);
                
                this.pendingRequests.set('humidity', { resolve, reject, timeout });
            });
            
            await this.sendCommand(this.commands.REQUEST_HUMIDITY);
            
            const result = await humidityPromise;
            console.log('Datos de humedad obtenidos:', result);
            return result;
            
        } catch (error) {
            console.error('Error al solicitar datos de humedad:', error);
            
            if (this.status.lastReading) {
                console.log('Devolviendo última lectura almacenada');
                return this.status.lastReading;
            }
            
            throw error;
        }
    }

    async requestWeight() {
        return await this.requestHumidity();
    }

    async requestStatus() {
        try {
            if (!this.isConnected()) {
                throw new Error('Humidímetro no conectado');
            }
            
            console.log('📡 Solicitando estado...');
            await this.sendCommand(this.commands.REQUEST_STATUS);
            
            return {
                connected: this.status.connected,
                scaleStatus: this.status.scaleStatus,
                lastReading: this.status.lastReading,
                lastWeight: this.status.lastWeight,
                weightUnit: this.status.weightUnit,
                error: this.status.error
            };
            
        } catch (error) {
            console.error('ERROR: Error solicitando estado:', error);
            throw error;
        }
    }

    async calibrate() {
        try {
            if (!this.isConnected()) {
                throw new Error('Humidímetro no conectado');
            }
            
            console.log('Enviando comando de calibración al dispositivo...');
            await this.sendCommand(this.commands.CALIBRATE);
            
            await new Promise(resolve => setTimeout(resolve, 1000));
            return { success: true, message: 'Comando de calibración enviado' };
            
        } catch (error) {
            console.error('ERROR: Error calibrando:', error);
            throw error;
        }
    }

    async reset() {
        try {
            if (!this.isConnected()) {
                throw new Error('Humidímetro no conectado');
            }
            
            console.log('Enviando comando de reinicio al dispositivo...');
            await this.sendCommand(this.commands.RESET);
            
            await new Promise(resolve => setTimeout(resolve, 1000));
            return { success: true, message: 'Comando de reset enviado' };
            
        } catch (error) {
            console.error('ERROR: Error reseteando:', error);
            throw error;
        }
    }

    onData(callback) {
        this.dataCallback = callback;
    }

    onStatusChange(callback) {
        this.statusCallback = callback;
    }

    notifyStatusChange() {
        if (this.statusCallback) {
            this.statusCallback(this.status);
        }
    }

    getConfig() {
        return { ...this.config };
    }

    getStatus() {
        return { 
            ...this.status,
            lastWeight: this.status.lastWeight,
            weightUnit: this.status.weightUnit,
            scaleStatus: this.status.scaleStatus,
            lastReading: this.status.lastReading
        };
    }

    isConnected() {
        return this.status.connected && this.port && this.port.isOpen;
    }

    getLastWeight() {
        return {
            weight: this.status.lastWeight,
            unit: this.status.weightUnit,
            status: this.status.scaleStatus,
            tipoGrano: this.status.lastGrainType,
            timestamp: new Date().toISOString()
        };
    }

    getLastHumidityReading() {
        return this.status.lastReading;
    }

    getLastReading() {
        return this.status.lastReading;
    }

    static async getAvailablePorts() {
        try {
            const ports = await SerialPort.list();
            return ports.filter(port => 
                port.path && 
                (port.path.includes('COM') || port.path.includes('/dev/tty'))
            );
        } catch (error) {
            console.error('ERROR: Error listando puertos:', error);
            return [];
        }
    }
}

module.exports = SerialManager;
