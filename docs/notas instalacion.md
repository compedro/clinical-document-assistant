Anotaciones Guia_operativa_despliegue

En los pasos 2.1 y 2.2 hay que corregir el comando en los que se usa 
llama-server
no lo reconoce como script ya que lo detecta como comando y no como ejecutable

comando utilizado: ".\llama-server.exe --list-devices" y 
".\llama-server.exe -m models\Qwen3-8B-Q4_K_M.gguf -ngl 99 -c 8192 --port 8080 --api-key <clave>"


Me e saltado la parte de acceso remoto ya que yo voy a probarlo local


Paso 5 
Aqui te quedas atascado ya que test_bge_m3.py no se creo y no puedes seguir