import os
import json
import csv
from datetime import datetime
from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from flask_socketio import SocketIO, emit

app = Flask(__name__)
app.config['SECRET_KEY'] = 'clave_secreta_hub'
CORS(app)
socketio = SocketIO(app, cors_allowed_origins="*", async_mode='gevent')

DATA_FILE = 'alarmas.json'
LOG_FILE = 'historial_sensores.csv'

def load_alarmas():
    if not os.path.exists(DATA_FILE):
        return []
    with open(DATA_FILE, 'r', encoding='utf-8') as f:
        try:
            return json.load(f)
        except json.JSONDecodeError:
            return []

def save_alarmas(alarmas):
    with open(DATA_FILE, 'w', encoding='utf-8') as f:
        json.dump(alarmas, f, indent=4)

def log_sensor_data(data):
    file_exists = os.path.isfile(LOG_FILE)
    with open(LOG_FILE, 'a', newline='', encoding='utf-8') as f:
        writer = csv.writer(f)
        if not file_exists:
            writer.writerow(['timestamp', 'sensor_id', 'valor'])
        
        timestamp = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
        for sensor_id, valor in data.items():
            writer.writerow([timestamp, sensor_id, valor])

@app.route('/')
def serve_index():
    return send_from_directory(os.getcwd(), 'index.html')

@app.route('/<path:filename>')
def serve_static(filename):
    return send_from_directory(os.getcwd(), filename)

# --- API REST ---

@app.route('/alarmas', methods=['GET'])
def get_all_alarmas():
    return jsonify(load_alarmas())

@app.route('/alarmas', methods=['POST'])
def create_alarma():
    alarmas = load_alarmas()
    data = request.json
    next_id = 1 if not alarmas else max(a["id"] for a in alarmas) + 1
    nueva = {
        "id": next_id,
        "sensor_id": data.get("sensor_id", ""),
        "umbral_maximo": data.get("umbral_maximo", 0),
        "umbral_minimo": data.get("umbral_minimo", 0),
        "activa": data.get("activa", True)
    }
    alarmas.append(nueva)
    save_alarmas(alarmas)
    return jsonify(nueva), 201

@app.route('/alarmas/<int:id>', methods=['PUT'])
def update_alarma(id):
    alarmas = load_alarmas()
    data = request.json
    alarma_idx = next((i for i, a in enumerate(alarmas) if a["id"] == id), None)
    
    if alarma_idx is None:
        return jsonify({"error": "Registro no encontrado"}), 404
        
    alarmas[alarma_idx].update({
        "sensor_id": data.get("sensor_id", alarmas[alarma_idx]["sensor_id"]),
        "umbral_maximo": data.get("umbral_maximo", alarmas[alarma_idx]["umbral_maximo"]),
        "umbral_minimo": data.get("umbral_minimo", alarmas[alarma_idx]["umbral_minimo"]),
        "activa": data.get("activa", alarmas[alarma_idx]["activa"])
    })
    save_alarmas(alarmas)
    return jsonify(alarmas[alarma_idx])

@app.route('/alarmas/<int:id>', methods=['DELETE'])
def delete_alarma(id):
    alarmas = load_alarmas()
    alarmas_filtradas = [a for a in alarmas if a["id"] != id]
    
    if len(alarmas) == len(alarmas_filtradas):
         return jsonify({"error": "Registro no encontrado"}), 404
         
    save_alarmas(alarmas_filtradas)
    return jsonify({"mensaje": "Registro eliminado exitosamente"})

# --- Websockets ---

@socketio.on('connect')
def handle_connect():
    # Para debuggear: ver quién se conectó
    print(f"Cliente conectado | IP: {request.remote_addr} | SID: {request.sid}")

@socketio.on('disconnect')
def handle_disconnect():
    print(f"Cliente desconectado | SID: {request.sid}")

@socketio.on('sensor_data')
def handle_sensor_data(data):
    log_sensor_data(data)
    emit('update_dashboard', data, broadcast=True)

@socketio.on('alarm_state')
def handle_alarm_state(state):
    emit('alarm_state', state, broadcast=True)
# -------------------------------

if __name__ == '__main__':
    print("Iniciando Hub de Sensores en puerto 5000...")
    socketio.run(app, host='0.0.0.0', port=5000)