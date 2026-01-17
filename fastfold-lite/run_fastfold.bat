@echo off
echo Starting FastFold Lite...

cd backend
python -m venv venv
call venv\Scripts\activate
pip install -q -r requirements.txt
start python app.py

cd ..\frontend
npm install --silent
npm start
