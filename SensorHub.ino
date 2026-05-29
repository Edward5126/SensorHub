#include <WiFi.h>
#include <ArduinoJson.h>
#include <WebSocketsClient.h>
#include <SocketIOclient.h>

const char* ssid = "HUAWEI P smart 2019";
const char* password = "xdxdxdxd";
const char* serverIP = "192.168.43.129"; 
const uint16_t serverPort = 5000;

SocketIOclient socketIO;
bool isConnected = false;

const int numSensors = 4;
const int sensorPins[] = {32, 33, 34, 35};
const int ledPins[] = {19, 18, 5, 17};
const int buzzerPin = 16;

const int disconnectThreshold = 15; 
unsigned long lastUpdate = 0;
const unsigned long updateInterval = 1000;

bool targetLedStates[4] = {false, false, false, false};
bool targetBuzzerState = false;
bool currentBuzzerState = false;

void setup() {
    Serial.begin(115200);

    pinMode(buzzerPin, OUTPUT);
    digitalWrite(buzzerPin, LOW);
    for (int i = 0; i < numSensors; i++) {
        pinMode(ledPins[i], OUTPUT);
        digitalWrite(ledPins[i], LOW);
    }

    WiFi.begin(ssid, password);
    while (WiFi.status() != WL_CONNECTED) {
        delay(500);
        Serial.print(".");
    }
    Serial.println("\n[Red] WiFi conectado");

    socketIO.begin(serverIP, serverPort, "/socket.io/?EIO=4");
    socketIO.onEvent(socketIOEvent);
}

void loop() {
    socketIO.loop();

    for (int i = 0; i < numSensors; i++) {
        digitalWrite(ledPins[i], targetLedStates[i] ? HIGH : LOW);
    }

    if (targetBuzzerState != currentBuzzerState) {
        if (targetBuzzerState) {
            tone(buzzerPin, 4000);
        } else {
            noTone(buzzerPin);
        }
        currentBuzzerState = targetBuzzerState;
    }

    if (isConnected && (millis() - lastUpdate > updateInterval)) {
        lastUpdate = millis();
        sendSensorData();
    }
}

void sendSensorData() {
    JsonDocument doc;
    JsonArray array = doc.to<JsonArray>();
    
    array.add("sensor_data");
    JsonObject data = array.add<JsonObject>();

    for (int i = 0; i < numSensors; i++) {
        int rawValue = analogRead(sensorPins[i]);
        String sensorId = "sensor_" + String(i + 1);

        if (rawValue > disconnectThreshold) {
            data[sensorId] = rawValue;
        }
    }

    String output;
    serializeJson(doc, output);
    socketIO.sendEVENT(output);
}

void socketIOEvent(socketIOmessageType_t type, uint8_t * payload, size_t length) {
    switch(type) {
        case sIOtype_DISCONNECT:
            Serial.println("[Hub] Desconectado del servidor central.");
            isConnected = false;
            break;
            
        case sIOtype_CONNECT:
            Serial.printf("[Hub] Enlace establecido. URL: %s\n", payload);
            socketIO.send(sIOtype_CONNECT, "/");
            isConnected = true;
            break;
            
        case sIOtype_EVENT:
            {
                JsonDocument doc;
                DeserializationError error = deserializeJson(doc, payload);
                
                if (!error) {
                    const char* eventName = doc[0];
                    
                    if (strcmp(eventName, "alarm_state") == 0) {
                        JsonObject state = doc[1];
                        bool generalAlarm = false;
                        
                        // Modificación exclusiva de variables de estado en memoria
                        for (int i = 0; i < numSensors; i++) {
                            String sId = "sensor_" + String(i + 1);
                            targetLedStates[i] = state[sId] | false;
                            
                            if (targetLedStates[i]) {
                                generalAlarm = true;
                            }
                        }
                        targetBuzzerState = generalAlarm;
                    }
                }
            }
            break;
            
        case sIOtype_ERROR:
            Serial.printf("[Hub] Error de protocolo: %s\n", payload);
            break;
    }
}
