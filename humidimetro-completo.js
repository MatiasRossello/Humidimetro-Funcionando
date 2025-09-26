// Sistema completo de humidímetro Tesma Plus 2 en español
class SistemaHumidimetro {
    constructor() {
        this.apiBaseUrl = 'http://localhost:3100/api';
        this.autoUpdateInterval = null;
        this.totalConsultas = 0;
        this.consultasExitosas = 0;
        this.configuracionActual = null;
        this.graficoActual = null;
        this.logPausado = false;
        this.logCount = 0;
        this.ultimaLecturaValida = null; // Para guardar la última lectura válida
        this.init();
    }

    async init() {
        this.agregarLog('Sistema de humidímetro iniciado', 'info');
        
        // Cargar configuración primero (de forma asíncrona)
        await this.cargarConfiguracion();
        
        this.cargarPuertosDisponibles(); // Cargar puertos al iniciar
        this.obtenerEstado();
        this.actualizarEstadisticas();
        
        
        // Event listeners
        document.getElementById('formConfiguracion').addEventListener('submit', this.guardarConfiguracion.bind(this));
        document.getElementById('formExportar').addEventListener('submit', this.exportarDatos.bind(this));
        document.getElementById('btnRefrescarPuertos').addEventListener('click', this.cargarPuertosDisponibles.bind(this));
        
        // Iniciar auto-actualización automáticamente al cargar la página
        setTimeout(() => {
            this.iniciarAutoActualizacion();
            this.agregarLog('Auto-actualización activada automáticamente', 'success');
        }, 2000); // Esperar 2 segundos para que se cargue todo

        // Conectar automáticamente al humidímetro con la última configuración
        setTimeout(() => {
            this.conectarAutomaticamente();
        }, 3000); // Esperar 3 segundos para que se cargue la configuración y se active el auto-actualizar
    }

    // ==================== UTILIDADES ====================
    
    mostrarAlerta(mensaje, tipo = 'info') {
        // Crear o encontrar el contenedor de alertas
        let alertsContainer = document.getElementById('alerts');
        if (!alertsContainer) {
            alertsContainer = document.createElement('div');
            alertsContainer.id = 'alerts';
            alertsContainer.className = 'mb-3';
            alertsContainer.style.position = 'relative';
            alertsContainer.style.zIndex = '1050';
            
            // Buscar un lugar adecuado para insertar las alertas
            const containerFluid = document.querySelector('.container-fluid.mt-4');
            
            if (containerFluid) {
                containerFluid.insertBefore(alertsContainer, containerFluid.firstChild);
            } else {
                // Si no encuentra container-fluid, agregar al body
                document.body.prepend(alertsContainer);
            }
        }
        
        const alertId = 'alert-' + Date.now();
        const alertHtml = `
            <div id="${alertId}" class="alert alert-${tipo} alert-dismissible fade show" role="alert" style="margin-bottom: 15px;">
                <strong>${mensaje}</strong>
                <button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button>
            </div>
        `;
        
        // Limpiar alertas anteriores y agregar la nueva
        alertsContainer.innerHTML = alertHtml;
        
        // Auto-remover después de 4 segundos
        setTimeout(() => {
            const alert = document.getElementById(alertId);
            if (alert) {
                alert.classList.remove('show');
                setTimeout(() => {
                    if (alert && alert.parentNode) {
                        alert.remove();
                    }
                }, 150);
            }
        }, 4000);
    }

    agregarLog(mensaje, tipo = 'info') {
        if (this.logPausado) return;
        
        const logContainer = document.getElementById('log-actividad');
        const timestamp = new Date().toLocaleTimeString();
        const logEntry = document.createElement('div');
        
        let color = '#333';
        let icon = 'fas fa-info-circle';
        if (tipo === 'success') {
            color = '#28a745';
            icon = 'fas fa-check-circle';
        }
        if (tipo === 'error') {
            color = '#dc3545';
            icon = 'fas fa-exclamation-circle';
        }
        if (tipo === 'warning') {
            color = '#ffc107';
            icon = 'fas fa-exclamation-triangle';
        }
        
        logEntry.innerHTML = `
            <div style="margin-bottom: 5px; border-left: 3px solid ${color}; padding-left: 10px;">
                <span style="color: #666; font-size: 0.8em;">[${timestamp}]</span> 
                <i class="${icon}" style="color: ${color}; margin: 0 5px;"></i>
                <span style="color: ${color};">${mensaje}</span>
            </div>
        `;
        logContainer.appendChild(logEntry);
        logContainer.scrollTop = logContainer.scrollHeight;
        
        this.logCount++;
        this.actualizarContadorLog();
    }

    actualizarContadorLog() {
        const logCountElement = document.getElementById('log-count');
        if (logCountElement) {
            logCountElement.textContent = this.logCount;
        }
    }

    actualizarEstadisticas() {
        // Elementos eliminados - ya no se actualizan las estadísticas rápidas
    }

    // ==================== APIs EN ESPAÑOL ====================
    
    async realizarPeticionAPI(endpoint, datos = {}) {
        this.totalConsultas++;
        
        try {
            this.agregarLog(`Consultando ${endpoint}...`, 'info');
            
            const response = await fetch(`${this.apiBaseUrl}/${endpoint}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                },
                body: JSON.stringify(datos)
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}: ${response.statusText}`);
            }

            const data = await response.json();
            
            if (data.exitoso) {
                this.consultasExitosas++;
                this.agregarLog(`${endpoint} - ${data.mensaje}`, 'success');
                
                // Mostrar JSON en el panel
                document.getElementById('json-response').textContent = JSON.stringify(data, null, 2);
                
                return data;
            } else {
                throw new Error(data.mensaje || 'Error desconocido');
            }
            
        } catch (error) {
            this.agregarLog(`Error en ${endpoint}: ${error.message}`, 'error');
            
            // Mostrar JSON de error
            const errorData = {
                "exitoso": false,
                "error": error.message,
                "timestamp": new Date().toISOString()
            };
            document.getElementById('json-response').textContent = JSON.stringify(errorData, null, 2);
            
            throw error;
        } finally {
            this.actualizarEstadisticas();
        }
    }

    // ==================== FUNCIONES PRINCIPALES ====================
    
    async obtenerHumedad(mostrarError = true) {
        try {
            const data = await this.realizarPeticionAPI('humedad');
            
            if (data.exitoso) {
                // Solo mostrar humedad si tenemos datos válidos y no estamos esperando
                if (data.datos.humedad !== null && data.datos.humedad !== undefined && 
                    data.datos.estado !== 'WAITING_DATA') {
                    
                    // Guardar la última humedad válida
                    this.ultimaHumedadValida = data.datos.humedad;
                    
                    // Actualizar interfaz con humedad válida
                    document.getElementById('humedad-actual').textContent = 
                        `${data.datos.humedad} ${data.datos.unidad}`;
                    
                    // Actualizar tipo de grano
                    const tipoGranoElemento = document.getElementById('tipo-grano-texto');
                    if (tipoGranoElemento && data.datos.tipoGrano) {
                        tipoGranoElemento.textContent = `Tipo: ${data.datos.tipoGrano}`;
                        
                        // Cambiar color del badge según el tipo de grano
                        const badgeGrano = document.getElementById('tipo-grano');
                        if (badgeGrano) {
                            // Remover clases anteriores
                            badgeGrano.className = badgeGrano.className.replace(/bg-\w+/g, '');
                            
                            // Todos los tipos de grano en color verde
                            badgeGrano.classList.add('bg-success');
                        }
                    }
                        
                    document.getElementById('ultima-actualizacion').textContent = 
                        `Última actualización: ${new Date().toLocaleString()}`;
                } else {
                    // No mostrar humedad si estamos esperando datos
                    document.getElementById('humedad-actual').textContent = '--- %';
                    
                    // Resetear tipo de grano
                    const tipoGranoElemento = document.getElementById('tipo-grano-texto');
                    if (tipoGranoElemento) {
                        tipoGranoElemento.textContent = 'Tipo: No especificado';
                        const badgeGrano = document.getElementById('tipo-grano');
                        if (badgeGrano) {
                            badgeGrano.className = badgeGrano.className.replace(/bg-\w+/g, '');
                            badgeGrano.classList.add('bg-success');
                        }
                    }
                    
                    document.getElementById('ultima-actualizacion').textContent = 
                        'Esperando datos...';
                }
                
                // Actualizar estado siempre
                document.getElementById('estado-humidimetro').textContent = 
                    data.datos.estado === 'WAITING_DATA' ? 'Esperando datos' : data.datos.estado;
                document.getElementById('estado-humidimetro').className = 
                    `badge fs-6 ${data.datos.estado === 'ESTABLE' ? 'bg-success' : 
                                 data.datos.estado === 'MOTION' ? 'bg-warning' : 
                                 data.datos.estado === 'CONNECTED' ? 'bg-info' : 
                                 data.datos.estado === 'WAITING_DATA' ? 'bg-secondary' : 'bg-secondary'}`;
                
                // Actualizar estado de conexión
                if (data.datos.estado === 'WAITING_DATA') {
                    document.getElementById('connection-status').className = 'status-indicator status-connecting';
                    document.getElementById('connection-text').textContent = 'Conectando...';
                } else {
                    document.getElementById('connection-status').className = 'status-indicator status-connected';
                    document.getElementById('connection-text').textContent = 'Conectado';
                }
            }
            
        } catch (error) {
            // Actualizar estado de conexión
            document.getElementById('connection-status').className = 'status-indicator status-disconnected';
            document.getElementById('connection-text').textContent = 'Desconectado';
            document.getElementById('peso-actual').textContent = '--- kg';
            document.getElementById('estado-bascula').textContent = 'DESCONECTADO';
            document.getElementById('estado-bascula').className = 'badge fs-6 bg-danger';
            
            // Solo mostrar alerta de error si se especifica (para evitar spam en auto-actualización)
            if (mostrarError) {
                this.mostrarAlerta(`Error al obtener peso: ${error.message}`, 'danger');
            }
        }
    }

    async obtenerEstado() {
        try {
            const data = await this.realizarPeticionAPI('estado');
            
            if (data.exitoso) {
                const estado = data.datos;
                
                // Actualizar conexión
                if (estado.conectado) {
                    document.getElementById('connection-status').className = 'status-indicator status-connected';
                    document.getElementById('connection-text').textContent = 'Conectado';
                } else {
                    document.getElementById('connection-status').className = 'status-indicator status-disconnected';
                    document.getElementById('connection-text').textContent = 'Desconectado';
                }
            }
            
        } catch (error) {
            this.agregarLog(`Error al obtener estado: ${error.message}`, 'error');
        }
    }

    async conectarHumidimetro() {
        try {
            const data = await this.realizarPeticionAPI('conectar');
            this.mostrarAlerta(data.mensaje, 'success');
            
            // Activar auto-actualización automáticamente al conectar
            if (!this.autoUpdateInterval) {
                this.iniciarAutoActualizacion();
            }
            
            // Actualizar estado después de conectar
            setTimeout(() => this.obtenerEstado(), 1000);
            
        } catch (error) {
            // Verificar si es error de puerto no configurado
            if (error.message.includes('Puerto no configurado')) {
                this.mostrarAlerta('ERROR: Error: No se ha configurado un puerto serie válido. Por favor, vaya a la pestaña "Configuración" y seleccione un puerto COM antes de intentar conectar.', 'danger');
            } else {
                this.mostrarAlerta(`Error al conectar: ${error.message}`, 'danger');
            }
        }
    }

    async desconectarHumidimetro() {
        try {
            // Detener auto-actualización antes de desconectar
            if (this.autoUpdateInterval) {
                this.detenerAutoActualizacion();
            }
            
            const data = await this.realizarPeticionAPI('desconectar');
            
            if (data.exitoso) {
                this.mostrarAlerta('Humidímetro desconectado exitosamente', 'info');
                this.agregarLog('Humidímetro desconectado', 'info');
                
                // Actualizar estado de la interfaz
                document.getElementById('connection-status').className = 'status-indicator status-disconnected';
                document.getElementById('connection-text').textContent = 'Desconectado';
                document.getElementById('estado-humidimetro').textContent = 'Desconectado';
                document.getElementById('estado-humidimetro').className = 'badge fs-6 bg-secondary';
                document.getElementById('humedad-actual').textContent = '--.--%';
                
                // Resetear tipo de grano
                const tipoGranoElemento = document.getElementById('tipo-grano-texto');
                if (tipoGranoElemento) {
                    tipoGranoElemento.textContent = 'Tipo: No especificado';
                    const badgeGrano = document.getElementById('tipo-grano');
                    if (badgeGrano) {
                        badgeGrano.className = badgeGrano.className.replace(/bg-\w+/g, '');
                        badgeGrano.classList.add('bg-success');
                    }
                }
            } else {
                this.mostrarAlerta(data.mensaje || 'Error al desconectar', 'danger');
            }
            
        } catch (error) {
            this.agregarLog(`Error al desconectar: ${error.message}`, 'error');
            this.mostrarAlerta(`Error al desconectar: ${error.message}`, 'danger');
        }
    }

    async conectarAutomaticamente() {
        try {
            // Verificar si hay configuración guardada
            if (!this.configuracionActual || !this.configuracionActual.puerto) {
                this.agregarLog('No hay configuración de puerto guardada, no se puede conectar automáticamente', 'warning');
                return;
            }

            this.agregarLog('Intentando conectar automáticamente con la configuración guardada...', 'info');
            
            // Intentar conectar
            await this.conectarHumidimetro();
            this.agregarLog('EXITO: Conexión automática exitosa', 'success');
            
        } catch (error) {
            this.agregarLog(`ADVERTENCIA: Error en conexión automática: ${error.message}`, 'warning');
            // No mostrar alerta de error para la conexión automática, solo log
        }
    }

    async guardarHumedadActual() {
        try {
            if (!this.ultimaHumedadValida || isNaN(this.ultimaHumedadValida)) {
                this.mostrarAlerta('No hay una humedad válida para guardar', 'warning');
                return;
            }

            const response = await fetch(`${this.apiBaseUrl}/guardar-peso`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    peso: this.ultimaHumedadValida  // Usar 'peso' porque el endpoint espera ese campo
                })
            });

            const data = await response.json();
            
            if (data.exitoso) {
                this.mostrarAlerta(`Datos de humedad guardados exitosamente: ${this.ultimaHumedadValida} %`, 'success');
                this.agregarLog(`Humedad guardada manualmente: ${this.ultimaHumedadValida} % (ID: ${data.datos.id_lectura})`, 'success');
                
                // Actualizar estadísticas después de guardar
                this.actualizarEstadisticas();
            } else {
                this.mostrarAlerta(`ERROR: Error al guardar: ${data.mensaje}`, 'danger');
            }
            
        } catch (error) {
            this.mostrarAlerta(`Error al guardar humedad: ${error.message}`, 'danger');
        }
    }

    // ==================== CONFIGURACIÓN ====================
    
    async guardarConfiguracion(event) {
        event.preventDefault();
        
        const config = {
            puerto: document.getElementById('puerto').value,
            velocidad: parseInt(document.getElementById('velocidad').value),
            bits_datos: parseInt(document.getElementById('bits_datos').value),
            bits_parada: parseInt(document.getElementById('bits_parada').value),
            paridad: document.getElementById('paridad').value,
            intervalo_actualizacion: parseFloat(document.getElementById('intervalo_actualizacion').value),
            idioma: 'es'
        };
        
        try {
            const data = await this.realizarPeticionAPI('configurar', config);
            this.mostrarAlerta(data.mensaje, 'success');
            
            // SOLUCIÓN SÚPER SIMPLE: Actualizar directamente del formulario
            this.actualizarConfiguracionSimple();
            
            // EXITO: APLICAR CAMBIOS DEL INTERVALO AL GUARDAR CONFIGURACIÓN
            if (this.autoUpdateInterval) {
                const nuevoIntervalo = parseFloat(document.getElementById('intervalo_actualizacion').value);
                this.detenerAutoActualizacion();
                this.iniciarAutoActualizacion();
                this.agregarLog(`Intervalo de auto-actualización configurado: ${nuevoIntervalo}s`, 'success');
            }
            
            this.agregarLog('Configuración actualizada y guardada', 'success');
            
        } catch (error) {
            this.mostrarAlerta(`Error al guardar configuración: ${error.message}`, 'danger');
        }
    }

    async cargarConfiguracion() {
        try {
            const data = await this.realizarPeticionAPI('obtener-configuracion');
            
            if (data.exitoso) {
                this.configuracionActual = data.datos;
                this.mostrarConfiguracionActual();
                
                // También actualizar el formulario con los valores cargados
                this.llenarFormularioConfiguracion(data.datos);
                
                this.agregarLog('Configuración cargada desde la base de datos', 'success');
            }
        } catch (error) {
            this.agregarLog(`Error cargando configuración: ${error.message}`, 'error');
            // Mostrar configuración por defecto en caso de error
            this.mostrarConfiguracionActual();
        }
    }

    async cargarPuertosDisponibles() {
        try {
            this.agregarLog('Cargando puertos disponibles...', 'info');
            
            const response = await fetch(`${this.apiBaseUrl}/puertos`);
            const data = await response.json();
            
            if (data.exitoso) {
                const selectPuerto = document.getElementById('puerto');
                const puertoActual = selectPuerto.value; // Preservar selección actual
                
                // Limpiar opciones existentes
                selectPuerto.innerHTML = '<option value="">Seleccionar puerto...</option>';
                
                // Agregar puertos encontrados
                data.datos.forEach(puerto => {
                    const option = document.createElement('option');
                    option.value = puerto.path;
                    option.textContent = `${puerto.path}${puerto.manufacturer ? ` (${puerto.manufacturer})` : ''}`;
                    selectPuerto.appendChild(option);
                });
                
                // Restaurar selección si era válida
                if (puertoActual && data.datos.find(p => p.path === puertoActual)) {
                    selectPuerto.value = puertoActual;
                }
                
                this.agregarLog(`${data.datos.length} puertos encontrados`, 'success');
                
                if (data.datos.length === 0) {
                    this.mostrarAlerta('No se encontraron puertos serie disponibles. Verifica que la báscula esté conectada.', 'warning');
                }
            } else {
                throw new Error(data.mensaje || 'Error al obtener puertos');
            }
        } catch (error) {
            this.agregarLog(`Error cargando puertos: ${error.message}`, 'error');
            this.mostrarAlerta(`Error al cargar puertos: ${error.message}`, 'danger');
        }
    }

    mostrarConfiguracionActual() {
        // Redirigir a la nueva función más robusta
        this.actualizarVistaConfiguracion();
    }

    actualizarConfiguracionDirecta() {
        // Función súper directa para actualizar la configuración actual
        const configDiv = document.getElementById('config-actual');
        
        if (!configDiv) {
            console.error('No se encontró config-actual');
            return;
        }
        
        if (!this.configuracionActual) {
            console.error('No hay configuración actual');
            return;
        }
        
        console.log('Actualizando configuración directamente:', this.configuracionActual);
        
        // Crear el HTML directamente
        const ahora = new Date().toLocaleString();
        
        configDiv.innerHTML = `
            <div class="row g-3">
                <div class="col-12">
                    <div class="d-flex align-items-center">
                        <i class="fas fa-usb text-primary me-2"></i>
                        <strong>Puerto:</strong>
                        <span class="badge bg-info ms-2">${this.configuracionActual.puerto || 'No configurado'}</span>
                    </div>
                </div>
                <div class="col-6">
                    <div class="d-flex align-items-center">
                        <i class="fas fa-tachometer-alt text-success me-2"></i>
                        <strong>Velocidad:</strong>
                        <span class="ms-2">${this.configuracionActual.velocidad || 9600} bps</span>
                    </div>
                </div>
                <div class="col-6">
                    <div class="d-flex align-items-center">
                        <i class="fas fa-layer-group text-warning me-2"></i>
                        <strong>Bits Datos:</strong>
                        <span class="ms-2">${this.configuracionActual.bits_datos || 8}</span>
                    </div>
                </div>
                <div class="col-6">
                    <div class="d-flex align-items-center">
                        <i class="fas fa-stop text-danger me-2"></i>
                        <strong>Bits Parada:</strong>
                        <span class="ms-2">${this.configuracionActual.bits_parada || 1}</span>
                    </div>
                </div>
                <div class="col-6">
                    <div class="d-flex align-items-center">
                        <i class="fas fa-equals text-secondary me-2"></i>
                        <strong>Paridad:</strong>
                        <span class="badge bg-secondary ms-2">${this.configuracionActual.paridad || 'none'}</span>
                    </div>
                </div>
                <div class="col-12">
                    <div class="d-flex align-items-center">
                        <i class="fas fa-clock text-info me-2"></i>
                        <strong>Intervalo:</strong>
                        <span class="ms-2">${formatearIntervalo(this.configuracionActual.intervalo_actualizacion)}</span>
                    </div>
                </div>
                <div class="col-12 mt-2">
                    <small class="text-success">
                        <i class="fas fa-check-circle me-1"></i>
                        Actualizado: ${ahora}
                    </small>
                </div>
            </div>
        `;
        
        // Efecto visual de actualización
        configDiv.style.border = '2px solid #28a745';
        configDiv.style.borderRadius = '5px';
        configDiv.style.transition = 'all 0.3s ease';
        
        setTimeout(() => {
            configDiv.style.border = '';
            configDiv.style.borderRadius = '';
        }, 1500);
        
        console.log('Configuración actualizada exitosamente');
    }

    async actualizarConfiguracionSimple() {
        // FUNCIÓN QUE OBTIENE LA CONFIGURACIÓN REAL DEL SERVIDOR
        console.log('=== OBTENIENDO CONFIGURACIÓN DEL SERVIDOR ===');
        
        const configDiv = document.getElementById('config-actual');
        
        if (!configDiv) {
            console.error('NO SE ENCONTRÓ EL DIV config-actual');
            alert('Error: No se encontró la sección de configuración actual');
            return;
        }

        try {
            // Llamar al API para obtener la configuración guardada
            const data = await this.realizarPeticionAPI('obtener-configuracion');
            
            if (data.exitoso && data.datos) {
                const config = data.datos;
                console.log('Configuración obtenida del servidor:', config);
                
                // Crear el HTML con los datos reales del servidor
                const ahora = new Date().toLocaleString();
                
                const nuevoHTML = `
                    <div class="row g-3">
                        <div class="col-12">
                            <div class="d-flex align-items-center">
                                <i class="fas fa-usb text-primary me-2"></i>
                                <strong>Puerto:</strong>
                                <span class="badge bg-info ms-2">${config.puerto || 'No configurado'}</span>
                            </div>
                        </div>
                        <div class="col-6">
                            <div class="d-flex align-items-center">
                                <i class="fas fa-tachometer-alt text-success me-2"></i>
                                <strong>Velocidad:</strong>
                                <span class="ms-2">${config.velocidad || 9600} bps</span>
                            </div>
                        </div>
                        <div class="col-6">
                            <div class="d-flex align-items-center">
                                <i class="fas fa-layer-group text-warning me-2"></i>
                                <strong>Bits Datos:</strong>
                                <span class="ms-2">${config.bits_datos || 8}</span>
                            </div>
                        </div>
                        <div class="col-6">
                            <div class="d-flex align-items-center">
                                <i class="fas fa-stop text-danger me-2"></i>
                                <strong>Bits Parada:</strong>
                                <span class="ms-2">${config.bits_parada || 1}</span>
                            </div>
                        </div>
                        <div class="col-6">
                            <div class="d-flex align-items-center">
                                <i class="fas fa-equals text-secondary me-2"></i>
                                <strong>Paridad:</strong>
                                <span class="badge bg-secondary ms-2">${config.paridad || 'none'}</span>
                            </div>
                        </div>
                        <div class="col-12">
                            <div class="d-flex align-items-center">
                                <i class="fas fa-clock text-info me-2"></i>
                                <strong>Intervalo:</strong>
                                <span class="ms-2">${formatearIntervalo(config.intervalo_actualizacion)}</span>
                            </div>
                        </div>
                        <div class="col-12 mt-3">
                            <small class="text-success">
                                <i class="fas fa-database me-1"></i>
                                Configuración del servidor - ${ahora}
                            </small>
                        </div>
                    </div>
                `;
                
                // Actualizar el contenido
                configDiv.innerHTML = nuevoHTML;
                
                // Guardar la configuración actual
                this.configuracionActual = config;
                
                console.log('=== CONFIGURACIÓN MOSTRADA DESDE SERVIDOR ===');
                this.agregarLog('Configuración actual obtenida del servidor', 'success');
                
            } else {
                throw new Error('No se pudo obtener la configuración del servidor');
            }
            
        } catch (error) {
            console.error('Error obteniendo configuración:', error);
            
            configDiv.innerHTML = `
                <div class="text-center text-danger">
                    <i class="fas fa-exclamation-triangle fa-2x mb-2"></i>
                    <p>Error al obtener la configuración del servidor</p>
                    <small>${error.message}</small>
                </div>
            `;
            
            this.agregarLog('Error obteniendo configuración del servidor', 'error');
        }
    }

    actualizarVistaConfiguracion() {
        const configDiv = document.getElementById('config-actual');
        
        if (!configDiv) {
            console.error('No se encontró el elemento config-actual');
            return;
        }
        
        console.log('Actualizando vista de configuración:', this.configuracionActual);
        
        if (this.configuracionActual) {
            const nuevoHTML = `
                <div class="row g-3">
                    <div class="col-12">
                        <div class="d-flex align-items-center">
                            <i class="fas fa-usb text-primary me-2"></i>
                            <strong>Puerto:</strong>
                            <span class="badge bg-info ms-2">${this.configuracionActual.puerto || 'No configurado'}</span>
                        </div>
                    </div>
                    <div class="col-6">
                        <div class="d-flex align-items-center">
                            <i class="fas fa-tachometer-alt text-success me-2"></i>
                            <strong>Velocidad:</strong>
                            <span class="ms-2">${this.configuracionActual.velocidad || 9600} bps</span>
                        </div>
                    </div>
                    <div class="col-6">
                        <div class="d-flex align-items-center">
                            <i class="fas fa-layer-group text-warning me-2"></i>
                            <strong>Bits Datos:</strong>
                            <span class="ms-2">${this.configuracionActual.bits_datos || 8}</span>
                        </div>
                    </div>
                    <div class="col-6">
                        <div class="d-flex align-items-center">
                            <i class="fas fa-stop text-danger me-2"></i>
                            <strong>Bits Parada:</strong>
                            <span class="ms-2">${this.configuracionActual.bits_parada || 1}</span>
                        </div>
                    </div>
                    <div class="col-6">
                        <div class="d-flex align-items-center">
                            <i class="fas fa-equals text-secondary me-2"></i>
                            <strong>Paridad:</strong>
                            <span class="badge bg-secondary ms-2">${this.configuracionActual.paridad || 'none'}</span>
                        </div>
                    </div>
                    <div class="col-12">
                        <div class="d-flex align-items-center">
                            <i class="fas fa-clock text-info me-2"></i>
                            <strong>Intervalo:</strong>
                            <span class="ms-2">${formatearIntervalo(this.configuracionActual.intervalo_actualizacion)}</span>
                        </div>
                    </div>
                    <div class="col-12 mt-2">
                        <small class="text-muted">
                            <i class="fas fa-sync-alt me-1"></i>
                            Actualizado: ${new Date().toLocaleString()}
                        </small>
                    </div>
                </div>
            `;
            
            configDiv.innerHTML = nuevoHTML;
            
            // Agregar efecto visual para mostrar que se actualizó
            configDiv.style.backgroundColor = '#f8f9fa';
            setTimeout(() => {
                configDiv.style.backgroundColor = '';
            }, 1000);
            
        } else {
            configDiv.innerHTML = `
                <div class="text-center text-muted">
                    <i class="fas fa-cog fa-2x mb-2"></i>
                    <p>No hay configuración cargada</p>
                </div>
            `;
        }
    }

    llenarFormularioConfiguracion(config) {
        // Llenar el formulario con los datos de configuración
        const puerto = document.getElementById('puerto');
        if (puerto && config.puerto) {
            puerto.value = config.puerto;
        }
        
        const velocidad = document.getElementById('velocidad');
        if (velocidad) {
            velocidad.value = config.velocidad || 9600;
        }
        
        const bitsDatos = document.getElementById('bits_datos');
        if (bitsDatos) {
            bitsDatos.value = config.bits_datos || 8;
        }
        
        const bitsParada = document.getElementById('bits_parada');
        if (bitsParada) {
            bitsParada.value = config.bits_parada || 1;
        }
        
        const paridad = document.getElementById('paridad');
        if (paridad) {
            paridad.value = config.paridad || 'none';
        }
        
        const intervalo = document.getElementById('intervalo_actualizacion');
        if (intervalo) {
            intervalo.value = config.intervalo_actualizacion || 2;
            // Actualizar el display también
            actualizarDisplayIntervalo(intervalo.value);
        }
    }

    // ==================== ESTADÍSTICAS Y GRÁFICOS ====================
    
    async actualizarEstadisticasCompletas() {
        try {
            const data = await this.realizarPeticionAPI('estadisticas');
            
            if (data.exitoso) {
                const stats = data.datos;
                // Estadísticas de API eliminadas - ya no se muestran
            }
            
        } catch (error) {
            this.agregarLog(`Error al obtener estadísticas: ${error.message}`, 'error');
        }
    }

    async generarGrafico() {
        try {
            console.log('=== GENERANDO GRÁFICO ===');
            
            const fechaInicio = document.getElementById('fecha-inicio-grafico').value;
            const fechaFin = document.getElementById('fecha-fin-grafico').value;
            const limite = parseInt(document.getElementById('limite-grafico').value);
            
            console.log('Parámetros:', { fechaInicio, fechaFin, limite });
            
            // Obtener datos de peso para el gráfico
            const datos = {
                fecha_inicio: fechaInicio,
                fecha_fin: fechaFin,
                limite: limite
            };
            
            // Usar el endpoint de historial en lugar del de gráfico
            const response = await this.realizarPeticionAPI('historial', datos);
            
            if (response.exitoso && response.datos && response.datos.length > 0) {
                console.log('Datos obtenidos:', response.datos.length, 'registros');
                
                // Destruir gráfico anterior si existe
                if (this.graficoActual) {
                    this.graficoActual.destroy();
                }
                
                // Preparar datos para Chart.js
                const labels = [];
                const values = [];
                
                response.datos.forEach((registro, index) => {
                    // Usar índice de medición en lugar de fecha completa para mejor legibilidad
                    labels.push(`Medición ${index + 1}`);
                    // Usar 'weight' en lugar de 'peso'
                    values.push(parseFloat(registro.weight));
                });
                
                // Calcular estadísticas del peso
                const estadisticas = this.calcularEstadisticasPeso(values);
                
                // Limpiar el contenedor y crear canvas más grande
                const container = document.getElementById('grafico-container');
                container.innerHTML = `
                    <div class="row">
                        <div class="col-12 mb-3">
                            <div class="card">
                                <div class="card-header bg-info text-white">
                                    <h6 class="mb-0"><i class="fas fa-calculator me-2"></i>Estadísticas de Peso</h6>
                                </div>
                                <div class="card-body">
                                    <div class="row g-3">
                                        <div class="col-md-3">
                                            <div class="text-center p-3 bg-light rounded">
                                                <h5 class="text-primary mb-0">${estadisticas.promedio}</h5>
                                                <small class="text-muted">Promedio</small>
                                            </div>
                                        </div>
                                        <div class="col-md-3">
                                            <div class="text-center p-3 bg-light rounded">
                                                <h5 class="text-success mb-0">${estadisticas.mediana}</h5>
                                                <small class="text-muted">Mediana</small>
                                            </div>
                                        </div>
                                        <div class="col-md-3">
                                            <div class="text-center p-3 bg-light rounded">
                                                <h5 class="text-warning mb-0">${estadisticas.moda}</h5>
                                                <small class="text-muted">Moda</small>
                                            </div>
                                        </div>
                                        <div class="col-md-3">
                                            <div class="text-center p-3 bg-light rounded">
                                                <h5 class="text-info mb-0">${estadisticas.desviacion}</h5>
                                                <small class="text-muted">Desviación Estándar</small>
                                            </div>
                                        </div>
                                        <div class="col-md-3">
                                            <div class="text-center p-3 bg-success text-white rounded">
                                                <h5 class="mb-0">${estadisticas.maximo}</h5>
                                                <small>Peso Máximo</small>
                                            </div>
                                        </div>
                                        <div class="col-md-3">
                                            <div class="text-center p-3 bg-danger text-white rounded">
                                                <h5 class="mb-0">${estadisticas.minimo}</h5>
                                                <small>Peso Mínimo</small>
                                            </div>
                                        </div>
                                        <div class="col-md-3">
                                            <div class="text-center p-3 bg-secondary text-white rounded">
                                                <h5 class="mb-0">${estadisticas.rango}</h5>
                                                <small>Rango</small>
                                            </div>
                                        </div>
                                        <div class="col-md-3">
                                            <div class="text-center p-3 bg-dark text-white rounded">
                                                <h5 class="mb-0">${response.datos.length}</h5>
                                                <small>Total Mediciones</small>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div class="col-12">
                            <canvas id="grafico-pesos" style="height: 500px; width: 100%;"></canvas>
                        </div>
                    </div>
                `;
                
                const ctx = document.getElementById('grafico-pesos').getContext('2d');
                
                // Crear el gráfico con Chart.js - enfocado en peso
                this.graficoActual = new Chart(ctx, {
                    type: 'line',
                    data: {
                        labels: labels,
                        datasets: [{
                            label: 'Peso (kg)',
                            data: values,
                            borderColor: '#28a745',
                            backgroundColor: 'rgba(40, 167, 69, 0.1)',
                            borderWidth: 3,
                            fill: true,
                            tension: 0.3,
                            pointBackgroundColor: '#28a745',
                            pointBorderColor: '#ffffff',
                            pointBorderWidth: 2,
                            pointRadius: 5,
                            pointHoverRadius: 8
                        }]
                    },
                    options: {
                        responsive: true,
                        maintainAspectRatio: false,
                        plugins: {
                            title: {
                                display: true,
                                text: `Análisis de Peso - ${response.datos.length} Mediciones`,
                                font: {
                                    size: 18,
                                    weight: 'bold'
                                },
                                color: '#333'
                            },
                            legend: {
                                display: true,
                                position: 'top'
                            },
                            tooltip: {
                                callbacks: {
                                    label: function(context) {
                                        return `Peso: ${context.parsed.y} kg`;
                                    },
                                    title: function(context) {
                                        return `${context[0].label}`;
                                    }
                                }
                            }
                        },
                        scales: {
                            x: {
                                display: true,
                                title: {
                                    display: true,
                                    text: 'Número de Medición',
                                    font: {
                                        size: 14,
                                        weight: 'bold'
                                    }
                                },
                                grid: {
                                    color: 'rgba(0,0,0,0.1)'
                                },
                                ticks: {
                                    maxTicksLimit: 15
                                }
                            },
                            y: {
                                display: true,
                                title: {
                                    display: true,
                                    text: 'Peso (kg)',
                                    font: {
                                        size: 14,
                                        weight: 'bold'
                                    }
                                },
                                grid: {
                                    color: 'rgba(0,0,0,0.1)'
                                },
                                beginAtZero: false,
                                ticks: {
                                    callback: function(value) {
                                        return value + ' kg';
                                    }
                                }
                            }
                        },
                        interaction: {
                            intersect: false,
                            mode: 'index'
                        }
                    }
                });
                
                console.log('=== GRÁFICO CREADO EXITOSAMENTE ===');
                
            } else {
                this.mostrarAlerta('No hay datos para mostrar en el gráfico', 'warning');
                console.log('No hay datos para el gráfico');
                
                // Mostrar mensaje en el contenedor
                const container = document.getElementById('grafico-container');
                container.innerHTML = `
                    <div class="text-center text-muted p-4">
                        <i class="fas fa-chart-line fa-3x mb-3"></i>
                        <p>No hay datos disponibles para mostrar en el gráfico</p>
                        <small>Intenta ajustar las fechas o verificar que haya registros de peso</small>
                    </div>
                `;
            }
            
        } catch (error) {
            console.error('Error generando gráfico:', error);
            this.mostrarAlerta(`Error al generar gráfico: ${error.message}`, 'danger');
            
            // Mostrar error en el contenedor
            const container = document.getElementById('grafico-container');
            container.innerHTML = `
                <div class="text-center text-danger p-4">
                    <i class="fas fa-exclamation-triangle fa-3x mb-3"></i>
                    <p>Error al generar el gráfico</p>
                    <small>${error.message}</small>
                </div>
            `;
        }
    }

    // ==================== ESTADÍSTICAS DE PESO ====================
    
    calcularEstadisticasPeso(valores) {
        if (!valores || valores.length === 0) {
            return {
                promedio: '0.00 kg',
                mediana: '0.00 kg',
                moda: 'N/A',
                desviacion: '0.00 kg',
                maximo: '0.00 kg',
                minimo: '0.00 kg',
                rango: '0.00 kg'
            };
        }
        
        // Ordenar valores para cálculos
        const valoresOrdenados = [...valores].sort((a, b) => a - b);
        
        // Promedio
        const promedio = valores.reduce((sum, val) => sum + val, 0) / valores.length;
        
        // Mediana
        let mediana;
        const mitad = Math.floor(valoresOrdenados.length / 2);
        if (valoresOrdenados.length % 2 === 0) {
            mediana = (valoresOrdenados[mitad - 1] + valoresOrdenados[mitad]) / 2;
        } else {
            mediana = valoresOrdenados[mitad];
        }
        
        // Moda (valor más frecuente)
        const frecuencias = {};
        valores.forEach(val => {
            const valRedondeado = Math.round(val * 10) / 10; // Redondear a 1 decimal
            frecuencias[valRedondeado] = (frecuencias[valRedondeado] || 0) + 1;
        });
        
        let moda = 'N/A';
        let maxFrecuencia = 0;
        for (const [valor, frecuencia] of Object.entries(frecuencias)) {
            if (frecuencia > maxFrecuencia && frecuencia > 1) {
                maxFrecuencia = frecuencia;
                moda = `${valor} kg (${frecuencia}x)`;
            }
        }
        
        // Desviación estándar
        const varianza = valores.reduce((sum, val) => sum + Math.pow(val - promedio, 2), 0) / valores.length;
        const desviacion = Math.sqrt(varianza);
        
        // Máximo y mínimo
        const maximo = Math.max(...valores);
        const minimo = Math.min(...valores);
        const rango = maximo - minimo;
        
        return {
            promedio: `${promedio.toFixed(2)} kg`,
            mediana: `${mediana.toFixed(2)} kg`,
            moda: moda,
            desviacion: `${desviacion.toFixed(2)} kg`,
            maximo: `${maximo.toFixed(2)} kg`,
            minimo: `${minimo.toFixed(2)} kg`,
            rango: `${rango.toFixed(2)} kg`
        };
    }

    // ==================== EXPORTACIÓN ====================
    
    async exportarDatos(event) {
        event.preventDefault();
        
        const datos = {
            tipo: document.getElementById('tipo-exportacion').value,
            fecha_inicio: document.getElementById('fecha-inicio-export').value,
            fecha_fin: document.getElementById('fecha-fin-export').value
        };
        
        try {
            const response = await this.realizarPeticionAPI('exportar-excel', datos);
            
            if (response.exitoso) {
                this.mostrarAlerta(
                    `Exportación completada: ${response.datos.archivo} (${response.datos.registros} registros)`, 
                    'success'
                );
                
                // Actualizar historial de exportaciones
                this.actualizarHistorialExportaciones();
            }
            
        } catch (error) {
            this.mostrarAlerta(`Error al exportar: ${error.message}`, 'danger');
        }
    }

    actualizarHistorialExportaciones() {
        // Esta función actualizaría el historial desde la base de datos
        const historialDiv = document.getElementById('historial-exportaciones');
        historialDiv.innerHTML = `
            <div class="alert alert-info">
                <i class="fas fa-info-circle me-2"></i>
                Los archivos exportados se guardan en la carpeta 'exports' del servidor.
            </div>
        `;
    }

    // ==================== CONTROL DE INTERVALO ====================
    
    actualizarIntervaloTiempoReal() {
        const intervaloInput = document.getElementById('intervalo_actualizacion');
        if (!intervaloInput) return;
        
        const nuevoIntervalo = parseFloat(intervaloInput.value) * 1000; // Convertir a ms
        
        // Solo cambiar si la auto-actualización está activa
        if (this.autoUpdateInterval) {
            clearInterval(this.autoUpdateInterval);
            this.autoUpdateInterval = setInterval(() => {
                this.obtenerHumedad();
            }, nuevoIntervalo);
            
            this.agregarLog(`Intervalo actualizado a ${intervaloInput.value} segundos`, 'info');
        }
    }

    // ==================== CONTROL AUTOMÁTICO ====================
    
    iniciarAutoActualizacion() {
        try {
            console.log('iniciarAutoActualizacion llamado');
            
            // Limpiar cualquier intervalo existente primero
            if (this.autoUpdateInterval) {
                clearInterval(this.autoUpdateInterval);
                this.autoUpdateInterval = null;
            }
            
            // Obtener intervalo del input si existe, sino usar 2 segundos por defecto
            const intervaloInput = document.getElementById('intervalo_actualizacion');
            const intervaloSegundos = intervaloInput ? parseFloat(intervaloInput.value) || 2 : 2;
            const intervaloMs = intervaloSegundos * 1000;
            
            // Actualizar UI inmediatamente
            const autoIcon = document.getElementById('auto-icon');
            const autoText = document.getElementById('auto-text');
            
            if (autoIcon) autoIcon.className = 'fas fa-pause me-2';
            if (autoText) autoText.textContent = 'Detener';
            
            // Configurar el intervalo
            this.autoUpdateInterval = setInterval(() => {
                this.obtenerHumedad(false); // No mostrar errores en auto-actualización
            }, intervaloMs);
            
            console.log('Auto-update interval set:', this.autoUpdateInterval);
            this.agregarLog(`Auto-actualización iniciada (${intervaloSegundos}s)`, 'info');
        } catch (error) {
            console.error('Error en iniciarAutoActualizacion:', error);
            this.agregarLog(`Error iniciando auto-actualización: ${error.message}`, 'error');
            this.mostrarAlerta(`Error en auto-actualización: ${error.message}`, 'danger');
        }
    }

    detenerAutoActualizacion() {
        console.log('detenerAutoActualizacion llamado, interval:', this.autoUpdateInterval);
        
        // Detener inmediatamente el intervalo
        if (this.autoUpdateInterval) {
            clearInterval(this.autoUpdateInterval);
            this.autoUpdateInterval = null;
        }
        
        // Actualizar UI inmediatamente sin esperar
        const autoIcon = document.getElementById('auto-icon');
        const autoText = document.getElementById('auto-text');
        
        if (autoIcon) autoIcon.className = 'fas fa-play me-2';
        if (autoText) autoText.textContent = 'Auto-Actualizar';
        
        this.agregarLog('Auto-actualización detenida', 'warning');
        console.log('Auto-actualización detenida');
    }

    toggleAutoUpdate() {
        try {
            console.log('toggleAutoUpdate llamado, autoUpdateInterval:', this.autoUpdateInterval);
            
            // Deshabilitar temporalmente el botón para evitar clics múltiples
            const autoButton = document.getElementById('btn-auto-update');
            if (autoButton) {
                autoButton.disabled = true;
                autoButton.classList.add('btn-processing');
                setTimeout(() => {
                    autoButton.disabled = false;
                    autoButton.classList.remove('btn-processing');
                }, 200); // Rehabilitar después de 200ms
            }
            
            if (this.autoUpdateInterval) {
                this.detenerAutoActualizacion();
            } else {
                this.iniciarAutoActualizacion();
            }
        } catch (error) {
            console.error('Error en toggleAutoUpdate:', error);
            this.agregarLog(`Error en toggle auto-update: ${error.message}`, 'error');
            this.mostrarAlerta(`Error en auto-actualización: ${error.message}`, 'danger');
        }
    }

    // ==================== FUNCIONES DE PRUEBA ====================
    
    async probarAPIES(endpoint) {
        try {
            const data = await this.realizarPeticionAPI(endpoint);
            this.mostrarAlerta(`API ${endpoint} funcionando correctamente`, 'success');
            
        } catch (error) {
            this.mostrarAlerta(`Error en API ${endpoint}: ${error.message}`, 'danger');
        }
    }

    copiarJSON() {
        const jsonText = document.getElementById('json-response').textContent;
        navigator.clipboard.writeText(jsonText).then(() => {
            this.mostrarAlerta('JSON copiado al portapapeles', 'success');
            this.agregarLog('JSON copiado al portapapeles', 'info');
        }).catch(err => {
            this.agregarLog('Error al copiar: ' + err.message, 'error');
        });
    }

    limpiarLog() {
        document.getElementById('log-actividad').innerHTML = '';
        this.logCount = 0;
        this.actualizarContadorLog();
        this.agregarLog('Registro limpiado', 'info');
    }

    // ==================== NUEVAS FUNCIONES PARA LOGS & DEBUG ====================
    
    pausarLog() {
        this.logPausado = !this.logPausado;
        const pauseIcon = document.getElementById('pause-icon');
        const pauseText = document.getElementById('pause-text');
        
        if (this.logPausado) {
            pauseIcon.className = 'fas fa-play me-1';
            pauseText.textContent = 'Reanudar';
            this.mostrarAlerta('Log pausado', 'warning');
        } else {
            pauseIcon.className = 'fas fa-pause me-1';
            pauseText.textContent = 'Pausar';
            this.agregarLog('Log reanudado', 'info');
        }
    }

    formatearJSON() {
        try {
            const jsonElement = document.getElementById('json-response');
            const jsonText = jsonElement.textContent;
            const parsed = JSON.parse(jsonText);
            jsonElement.textContent = JSON.stringify(parsed, null, 2);
            this.mostrarAlerta('JSON formateado correctamente', 'success');
        } catch (error) {
            this.mostrarAlerta('Error al formatear JSON: ' + error.message, 'danger');
        }
    }

    async exportarLogs() {
        try {
            const logContainer = document.getElementById('log-actividad');
            const logs = Array.from(logContainer.children).map(entry => entry.textContent.trim());
            
            const logData = {
                timestamp: new Date().toISOString(),
                total_entries: logs.length,
                logs: logs
            };
            
            const blob = new Blob([JSON.stringify(logData, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            
            const a = document.createElement('a');
            a.href = url;
            a.download = `bascula_logs_${new Date().toISOString().slice(0, 19).replace(/[:.]/g, '-')}.json`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            
            this.mostrarAlerta('Logs exportados correctamente', 'success');
            this.agregarLog('Logs exportados a archivo JSON', 'success');
            
        } catch (error) {
            this.mostrarAlerta('Error al exportar logs: ' + error.message, 'danger');
        }
    }
}

// ==================== FUNCIONES GLOBALES ====================

let sistemaHumidimetro;

// Funciones para botones
function obtenerHumedad() { sistemaHumidimetro.obtenerHumedad(true); } // Mostrar errores en llamadas manuales
function conectarHumidimetro() { sistemaHumidimetro.conectarHumidimetro(); }
function desconectarHumidimetro() { sistemaHumidimetro.desconectarHumidimetro(); }
function guardarHumedadActual() { sistemaHumidimetro.guardarHumedadActual(); }
function toggleAutoUpdate() { sistemaHumidimetro.toggleAutoUpdate(); }
function generarGrafico() { sistemaHumidimetro.generarGrafico(); }
function probarAPIES(endpoint) { sistemaHumidimetro.probarAPIES(endpoint); }
function copiarJSON() { sistemaHumidimetro.copiarJSON(); }
function limpiarLog() { sistemaHumidimetro.limpiarLog(); }
function pausarLog() { sistemaHumidimetro.pausarLog(); }
function formatearJSON() { sistemaHumidimetro.formatearJSON(); }
function exportarLogs() { sistemaHumidimetro.exportarLogs(); }

// Función para formatear consistentemente el intervalo
function formatearIntervalo(valor) {
    const valorNum = parseFloat(valor);
    // Solo usar 2 como default si el valor es realmente inválido (NaN, null, undefined)
    if (isNaN(valorNum) || valorNum === null || valorNum === undefined) {
        return "2.0s";
    }
    
    if (valorNum < 1) {
        return `${valorNum.toFixed(1)}s`;
    } else {
        return `${valorNum.toFixed(1)}s`;
    }
}

// Función segura para actualizar solo el display del intervalo
function actualizarDisplayIntervalo(valor) {
    const display = document.getElementById('intervalo-display');
    if (display) {
        const valorNum = parseFloat(valor);
        let textoDisplay;
        
        if (valorNum < 1) {
            // Para valores menores a 1 segundo, mostrar en milisegundos si es muy pequeño
            if (valorNum < 0.1) {
                textoDisplay = `${Math.round(valorNum * 1000)}ms`;
            } else {
                textoDisplay = `${valorNum.toFixed(1)}s`;
            }
        } else {
            // Para valores de 1 segundo o más
            textoDisplay = `${valorNum.toFixed(1)}s`;
        }
        
        display.textContent = textoDisplay;
        
        // IMPORTANTE: NO aplicar cambios inmediatamente - solo actualizar el display
        // Los cambios se aplicarán cuando el usuario guarde la configuración
    }
}

// Función para actualizar la interfaz del auto-actualizar
function actualizarInterfazAutoActualizar(activo) {
    const autoIcon = document.getElementById('auto-icon');
    const autoText = document.getElementById('auto-text');
    
    if (activo) {
        autoIcon.className = 'fas fa-pause me-2';
        autoText.textContent = 'Detener';
    } else {
        autoIcon.className = 'fas fa-play me-2';
        autoText.textContent = 'Auto-Actualizar';
    }
}

// Función para el botón de actualizar configuración
function actualizarConfiguracionManual() {
    if (sistemaHumidimetro) {
        sistemaHumidimetro.actualizarConfiguracionSimple();
    } else {
        console.error('Sistema de báscula no está disponible');
        alert('Error: Sistema no disponible');
    }
}

// Inicialización cuando el DOM esté listo
document.addEventListener('DOMContentLoaded', () => {
    sistemaHumidimetro = new SistemaHumidimetro();
    
    // Actualizar estadísticas al cambiar de pestaña
    document.getElementById('stats-tab').addEventListener('click', () => {
        setTimeout(() => sistemaHumidimetro.actualizarEstadisticasCompletas(), 100);
    });
    
    // Configurar fechas por defecto
    const hoy = new Date().toISOString().split('T')[0];
    const hace7dias = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
    
    document.getElementById('fecha-inicio-grafico').value = hace7dias;
    document.getElementById('fecha-fin-grafico').value = hoy;
    document.getElementById('fecha-inicio-export').value = hace7dias;
    document.getElementById('fecha-fin-export').value = hoy;
    
    // Inicializar display del intervalo
    const intervaloInput = document.getElementById('intervalo_actualizacion');
    if (intervaloInput) {
        actualizarDisplayIntervalo(intervaloInput.value);
    }
});

// Funciones adicionales que faltan
function guardarLecturaActual() { sistemaHumidimetro.guardarHumedadActual(); }
function calibrarHumidimetro() { sistemaHumidimetro.probarAPIES('calibrar'); }
function resetHumidimetro() { sistemaHumidimetro.probarAPIES('reset'); }
function actualizarConfiguracionManual() { sistemaHumidimetro.actualizarConfiguracionSimple(); }

// Cleanup al cerrar la página
window.addEventListener('beforeunload', () => {
    if (sistemaHumidimetro) {
        sistemaHumidimetro.detenerAutoActualizacion();
    }
});
