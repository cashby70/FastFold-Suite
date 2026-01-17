#!/bin/bash

echo "Starting FastFold Lite..."

# Start backend
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -q -r requirements.txt
python app.py &
BACKEND_PID=$!

cd ../frontend
npm install --silent
npm start

kill $BACKEND_PID
