cmake_minimum_required(VERSION 3.20)
project(qnx8_sensor_resmgr LANGUAGES C)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)

add_executable(qnx8_sensor_resmgr main.c)

if(CMAKE_SYSTEM_NAME STREQUAL "QNX")
    # QNX OS 8.0 links slog2 and shared io-sock libsocket dynamically (never libsocket.a)
    target_link_libraries(qnx8_sensor_resmgr PRIVATE slog2 socket)
endif()
