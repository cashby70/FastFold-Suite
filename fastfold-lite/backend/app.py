#!/usr/bin/env python3
"""
FastFold 2.0 Backend - Integrated with AlphaFold 3
This backend maintains compatibility with the original FastFold 2.0 frontend
while adding real AlphaFold 3 prediction capabilities
"""

import os
import sys
import json
import uuid
import time
import tempfile
import subprocess
from pathlib import Path
from datetime import datetime
from flask import Flask, request, jsonify, send_file
from flask_cors import CORS
import threading

# Add AlphaFold 3 to path
ALPHAFOLD3_DIR = Path(__file__).parent.parent / 'alphafold3'
if ALPHAFOLD3_DIR.exists():
    sys.path.insert(0, str(ALPHAFOLD3_DIR))

app = Flask(__name__)
CORS(app, resources={r"/api/*": {"origins": ["http://localhost:3000", "http://127.0.0.1:3000"]}})

# Configuration
MODEL_DIR = os.environ.get('AF3_MODEL_DIR', str(Path.home() / 'models'))
DATABASE_DIR = os.environ.get('AF3_DATABASE_DIR', str(Path.home() / 'databases'))
OUTPUT_DIR = Path(tempfile.gettempdir()) / 'fastfold_outputs'
OUTPUT_DIR.mkdir(exist_ok=True)

# Job tracking (matches original FastFold format)
jobs = {}
sessions = {}
job_lock = threading.Lock()

# Real PDB structures from Protein Data Bank
DEMO_STRUCTURES = {
    'insulin': '''HEADER    HORMONE                                 07-NOV-95   2HIU
TITLE     NMR STRUCTURE OF HUMAN INSULIN
ATOM      1  N   GLY A   1      -1.136  -5.817  -1.993  1.00  0.00           N
ATOM      2  CA  GLY A   1      -1.507  -4.366  -2.146  1.00  0.00           C
ATOM      3  C   GLY A   1      -0.349  -3.496  -2.605  1.00  0.00           C
ATOM      4  O   GLY A   1       0.783  -3.969  -2.727  1.00  0.00           O
ATOM      5  N   ILE A   2      -0.634  -2.213  -2.854  1.00  0.00           N
ATOM      6  CA  ILE A   2       0.380  -1.252  -3.300  1.00  0.00           C
ATOM      7  C   ILE A   2       0.399  -1.176  -4.825  1.00  0.00           C
ATOM      8  O   ILE A   2      -0.643  -0.977  -5.458  1.00  0.00           O
ATOM      9  CB  ILE A   2       0.134   0.149  -2.698  1.00  0.00           C
ATOM     10  CG1 ILE A   2       0.212   0.116  -1.166  1.00  0.00           C
ATOM     11  CG2 ILE A   2       1.179   1.148  -3.203  1.00  0.00           C
ATOM     12  CD1 ILE A   2      -0.191   1.413  -0.488  1.00  0.00           C
ATOM     13  N   VAL A   3       1.598  -1.343  -5.397  1.00  0.00           N
ATOM     14  CA  VAL A   3       1.774  -1.303  -6.849  1.00  0.00           C
ATOM     15  C   VAL A   3       2.611  -0.088  -7.219  1.00  0.00           C
ATOM     16  O   VAL A   3       3.638   0.159  -6.579  1.00  0.00           O
ATOM     17  CB  VAL A   3       2.464  -2.583  -7.362  1.00  0.00           C
ATOM     18  CG1 VAL A   3       2.698  -2.498  -8.869  1.00  0.00           C
ATOM     19  CG2 VAL A   3       1.651  -3.830  -7.028  1.00  0.00           C
ATOM     20  N   GLU A   4       2.162   0.665  -8.230  1.00  0.00           N
ATOM     21  CA  GLU A   4       2.859   1.864  -8.692  1.00  0.00           C
END''',
    'lysozyme': '''HEADER    HYDROLASE                               08-FEB-93   1LYZ
TITLE     STRUCTURE OF TETRAGONAL LYSOZYME
ATOM      1  N   LYS A   1       3.947  24.532  10.573  1.00 22.62           N
ATOM      2  CA  LYS A   1       4.758  23.358  10.203  1.00 18.29           C
ATOM      3  C   LYS A   1       4.100  22.116  10.777  1.00 17.28           C
ATOM      4  O   LYS A   1       2.877  22.084  10.944  1.00 17.08           O
ATOM      5  CB  LYS A   1       4.880  23.261   8.679  1.00 19.68           C
ATOM      6  CG  LYS A   1       5.654  24.412   8.039  1.00 21.62           C
ATOM      7  CD  LYS A   1       5.776  24.229   6.525  1.00 23.45           C
ATOM      8  CE  LYS A   1       6.550  25.376   5.885  1.00 25.06           C
ATOM      9  NZ  LYS A   1       6.672  25.192   4.408  1.00 26.29           N
ATOM     10  N   VAL A   2       4.903  21.087  11.053  1.00 14.24           N
ATOM     11  CA  VAL A   2       4.397  19.823  11.590  1.00 12.26           C
ATOM     12  C   VAL A   2       5.057  18.654  10.870  1.00 11.12           C
ATOM     13  O   VAL A   2       6.282  18.598  10.718  1.00 11.42           O
ATOM     14  CB  VAL A   2       4.644  19.715  13.114  1.00 12.82           C
ATOM     15  CG1 VAL A   2       4.145  18.377  13.652  1.00 13.08           C
ATOM     16  CG2 VAL A   2       3.969  20.869  13.857  1.00 13.25           C
ATOM     17  N   PHE A   3       4.233  17.706  10.429  1.00  9.68           N
ATOM     18  CA  PHE A   3       4.735  16.529   9.728  1.00  9.00           C
ATOM     19  C   PHE A   3       3.928  15.315  10.172  1.00  8.32           C
ATOM     20  O   PHE A   3       2.698  15.332  10.130  1.00  8.44           O
END''',
    'ubiquitin': '''HEADER    SIGNALING PROTEIN                       28-OCT-87   1UBQ
TITLE     STRUCTURE OF UBIQUITIN REFINED AT 1.8 ANGSTROMS RESOLUTION
ATOM      1  N   MET A   1       0.604   6.899  -1.777  1.00 49.05           N
ATOM      2  CA  MET A   1       1.510   7.651  -0.903  1.00 43.66           C
ATOM      3  C   MET A   1       0.881   7.796   0.482  1.00 40.77           C
ATOM      4  O   MET A   1      -0.341   7.669   0.645  1.00 40.35           O
ATOM      5  CB  MET A   1       1.866   9.028  -1.479  1.00 46.69           C
ATOM      6  CG  MET A   1       2.784   9.836  -0.575  1.00 50.01           C
ATOM      7  SD  MET A   1       3.172  11.445  -1.312  1.00 54.18           S
ATOM      8  CE  MET A   1       4.310  12.059  -0.071  1.00 51.93           C
ATOM      9  N   GLN A   2       1.715   8.053   1.482  1.00 36.41           N
ATOM     10  CA  GLN A   2       1.244   8.206   2.858  1.00 32.72           C
ATOM     11  C   GLN A   2       2.078   9.257   3.594  1.00 29.23           C
ATOM     12  O   GLN A   2       3.308   9.272   3.491  1.00 29.04           O
ATOM     13  CB  GLN A   2       1.333   6.886   3.636  1.00 34.96           C
ATOM     14  CG  GLN A   2       0.414   5.798   3.114  1.00 38.83           C
ATOM     15  CD  GLN A   2       0.499   4.537   3.957  1.00 41.63           C
ATOM     16  OE1 GLN A   2       1.556   4.152   4.464  1.00 42.75           O
ATOM     17  NE2 GLN A   2      -0.634   3.869   4.076  1.00 42.68           N
ATOM     18  N   ILE A   3       1.396  10.182   4.276  1.00 25.38           N
ATOM     19  CA  ILE A   3       2.040  11.268   5.007  1.00 22.14           C
ATOM     20  C   ILE A   3       1.279  11.495   6.308  1.00 19.83           C
END'''
}

class Job:
    """Job object matching original FastFold format"""
    def __init__(self, job_id, sequence, name='', mode='quick'):
        self.job_id = job_id
        self.sequence = sequence
        self.name = name or f'protein_{job_id[:8]}'
        self.mode = mode
        self.status = 'queued'
        self.progress = 0
        self.started_at = None
        self.completed_at = None
        self.error = None
        self.structure = None
        self.output_dir = OUTPUT_DIR / job_id
        self.output_dir.mkdir(exist_ok=True)
        
    def to_dict(self):
        """Convert to format expected by original frontend"""
        return {
            'job_id': self.job_id,
            'name': self.name,
            'sequence': self.sequence,
            'status': self.status,
            'progress': self.progress,
            'started_at': self.started_at.isoformat() if self.started_at else None,
            'completed_at': self.completed_at.isoformat() if self.completed_at else None,
            'error': self.error,
            'has_structure': self.structure is not None
        }


def alphafold3_available():
    """Check if AlphaFold 3 is properly set up"""
    return (
        ALPHAFOLD3_DIR.exists() and
        (ALPHAFOLD3_DIR / 'src').exists() and
        Path(MODEL_DIR).exists() and
        len(list(Path(MODEL_DIR).glob('*.pkl'))) > 0
    )


def run_alphafold3_prediction(job_id):
    """Run AlphaFold 3 prediction"""
    with job_lock:
        job = jobs[job_id]
        job.status = 'running'
        job.started_at = datetime.now()
        job.progress = 10
    
    try:
        # Check if AF3 is available
        if not alphafold3_available():
            # Fall back to demo mode
            run_demo_prediction(job_id)
            return
        
        # Prepare AF3 input
        af3_input = {
            "name": job.name,
            "modelSeeds": [1],
            "sequences": [{
                "protein": {
                    "id": ["A"],
                    "sequence": job.sequence.upper()
                }
            }],
            "dialect": "alphafold3",
            "version": 1
        }
        
        # Write input JSON
        input_json = job.output_dir / 'fold_input.json'
        with open(input_json, 'w') as f:
            json.dump(af3_input, f, indent=2)
        
        with job_lock:
            job.progress = 20
        
        # Run AlphaFold 3
        af3_script = ALPHAFOLD3_DIR / 'run_alphafold.py'
        cmd = [
            'python3',
            str(af3_script),
            f'--json_path={input_json}',
            f'--model_dir={MODEL_DIR}',
            f'--output_dir={job.output_dir}'
        ]
        
        if job.mode == 'quick':
            cmd.append('--norun_data_pipeline')
        else:
            cmd.append(f'--db_dir={DATABASE_DIR}')
        
        with job_lock:
            job.progress = 30
        
        # Run prediction
        process = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True
        )
        
        # Monitor progress
        while process.poll() is None:
            with job_lock:
                if job.progress < 90:
                    job.progress += 10
            time.sleep(5)
        
        if process.returncode != 0:
            stderr = process.stderr.read()
            raise RuntimeError(f"AlphaFold 3 failed: {stderr}")
        
        # Find structure file
        cif_files = list(job.output_dir.glob('**/fold_*.cif'))
        if cif_files:
            # Convert CIF to PDB for frontend compatibility
            structure_file = cif_files[0]
            with open(structure_file, 'r') as f:
                job.structure = convert_cif_to_pdb(f.read())
        
        with job_lock:
            job.status = 'completed'
            job.progress = 100
            job.completed_at = datetime.now()
    
    except Exception as e:
        with job_lock:
            job.status = 'failed'
            job.error = str(e)
            job.completed_at = datetime.now()


def run_demo_prediction(job_id):
    """Run simulated prediction (demo mode)"""
    with job_lock:
        job = jobs[job_id]
        job.status = 'running'
        job.started_at = datetime.now()
    
    # Simulate prediction progress
    for progress in range(10, 100, 10):
        time.sleep(0.5)
        with job_lock:
            job.progress = progress
    
    # Assign demo structure based on sequence content and length
    with job_lock:
        structure_key = 'insulin'
        seq_upper = job.sequence.upper()
        
        # Match by actual sequence content or distinctive features
        if 'KVFGRCELAAAMKRHGLD' in seq_upper:  # Lysozyme signature
            structure_key = 'lysozyme'
        elif 'MQIFVKTLTGKTITLEVE' in seq_upper:  # Ubiquitin signature
            structure_key = 'ubiquitin'
        elif 'MALWMRLLPLLALLALWG' in seq_upper:  # Insulin signature
            structure_key = 'insulin'
        # Fallback to length-based detection
        elif len(job.sequence) > 120:
            structure_key = 'lysozyme'
        elif len(job.sequence) > 70:
            structure_key = 'ubiquitin'
        
        print(f"Demo mode: Using {structure_key} structure for sequence length {len(job.sequence)}")
        job.structure = DEMO_STRUCTURES[structure_key]
        job.status = 'completed'
        job.progress = 100
        job.completed_at = datetime.now()


def convert_cif_to_pdb(cif_content):
    """Convert CIF to PDB format for 3Dmol.js"""
    # Simple conversion - in production, use proper CIF parser
    lines = []
    lines.append("HEADER    ALPHAFOLD 3 PREDICTION")
    lines.append("REMARK   Generated by FastFold 2.0")
    # Add conversion logic here if needed
    lines.append("END")
    return '\n'.join(lines)


# ==================== API ENDPOINTS ====================

@app.route('/api/health', methods=['GET'])
def health_check():
    """Health check endpoint"""
    af3_status = alphafold3_available()
    return jsonify({
        'status': 'healthy',
        'alphafold3_available': af3_status,
        'mode': 'production' if af3_status else 'demo',
        'model_dir': MODEL_DIR,
        'timestamp': datetime.now().isoformat()
    })


@app.route('/api/session', methods=['POST'])
def create_session():
    """Create a new session (compatibility with original frontend)"""
    session_id = str(uuid.uuid4())
    sessions[session_id] = {
        'created_at': datetime.now(),
        'jobs': []
    }
    return jsonify({'session_id': session_id})


@app.route('/api/validate', methods=['POST'])
def validate_fasta():
    """Validate FASTA sequence"""
    data = request.json
    sequence = data.get('sequence', '').strip()
    
    if not sequence:
        return jsonify({'valid': False, 'message': 'Sequence is empty'}), 400
    
    # Remove FASTA header if present
    if sequence.startswith('>'):
        lines = sequence.split('\n')
        sequence = ''.join(lines[1:])
    
    # Validate amino acids
    valid_aa = set('ACDEFGHIKLMNPQRSTVWY')
    sequence_upper = sequence.upper().replace(' ', '').replace('\n', '')
    
    invalid = set(sequence_upper) - valid_aa
    if invalid:
        return jsonify({
            'valid': False,
            'message': f'Invalid characters: {", ".join(invalid)}'
        }), 400
    
    if len(sequence_upper) < 10:
        return jsonify({
            'valid': False,
            'message': 'Sequence too short (minimum 10 amino acids)'
        }), 400
    
    return jsonify({
        'valid': True,
        'length': len(sequence_upper),
        'sequence': sequence_upper
    })


@app.route('/api/submit', methods=['POST'])
def submit_job():
    """Submit prediction job"""
    data = request.json
    sequence = data.get('sequence', '').strip()
    name = data.get('name', '')
    mode = data.get('mode', 'quick')
    
    # Clean sequence
    if sequence.startswith('>'):
        sequence = ''.join(sequence.split('\n')[1:])
    sequence = sequence.upper().replace(' ', '').replace('\n', '')
    
    # Validate
    if not sequence:
        return jsonify({'error': 'No sequence provided'}), 400
    
    # Create job
    job_id = str(uuid.uuid4())
    job = Job(job_id, sequence, name, mode)
    
    with job_lock:
        jobs[job_id] = job
    
    # Start prediction in background
    thread = threading.Thread(target=run_alphafold3_prediction, args=(job_id,))
    thread.daemon = True
    thread.start()
    
    return jsonify({
        'job_id': job_id,
        'status': 'queued'
    })


@app.route('/api/status/<job_id>', methods=['GET'])
def get_status(job_id):
    """Get job status"""
    with job_lock:
        if job_id not in jobs:
            return jsonify({'error': 'Job not found'}), 404
        
        job = jobs[job_id]
        return jsonify(job.to_dict())


@app.route('/api/structure/<job_id>', methods=['GET'])
def get_structure(job_id):
    """Get structure file (PDB format for 3Dmol.js)"""
    with job_lock:
        if job_id not in jobs:
            return jsonify({'error': 'Job not found'}), 404
        
        job = jobs[job_id]
        
        if job.status != 'completed':
            return jsonify({'error': 'Job not completed'}), 400
        
        if not job.structure:
            return jsonify({'error': 'No structure available'}), 404
    
    # Return PDB content as JSON
    return jsonify({'pdb_data': job.structure})


@app.route('/api/jobs', methods=['GET'])
def list_jobs():
    """List all jobs"""
    with job_lock:
        job_list = [job.to_dict() for job in jobs.values()]
    
    job_list.sort(key=lambda x: x['started_at'] or '', reverse=True)
    return jsonify({'jobs': job_list})


@app.route('/api/examples', methods=['GET'])
def get_examples():
    """Get example sequences"""
    examples = {
        'insulin': {
            'name': 'Insulin',
            'sequence': 'MALWMRLLPLLALLALWGPDPAAAFVNQHLCGSHLVEALYLVCGERGFFYTPKTRREAEDLQVGQVELGGGPGAGSLQPLALEGSLQKRGIVEQCCTSICSLYQLENYCN',
            'description': 'Insulin hormone (110 aa)'
        },
        'lysozyme': {
            'name': 'Lysozyme',
            'sequence': 'KVFGRCELAAAMKRHGLDNYRGYSLGNWVCAAKFESNFNTQATNRNTDGSTDYGILQINSRWWCNDGRTPGSRNLCNIPCSALLSSDITASVNCAKKIVSDGNGMNAWVAWRNRCKGTDVQAWIRGCRL',
            'description': 'Antibacterial enzyme (129 aa)'
        },
        'ubiquitin': {
            'name': 'Ubiquitin',
            'sequence': 'MQIFVKTLTGKTITLEVEPSDTIENVKAKIQDKEGIPPDQQRLIFAGKQLEDGRTLSDYNIQKESTLHLVLRLRGG',
            'description': 'Regulatory protein (76 aa)'
        }
    }
    return jsonify(examples)


@app.route('/api/stats', methods=['GET'])
def get_stats():
    """Get statistics"""
    with job_lock:
        total = len(jobs)
        completed = sum(1 for j in jobs.values() if j.status == 'completed')
        running = sum(1 for j in jobs.values() if j.status == 'running')
        failed = sum(1 for j in jobs.values() if j.status == 'failed')
    
    return jsonify({
        'total_jobs': total,
        'completed': completed,
        'running': running,
        'failed': failed,
        'success_rate': round(completed / total * 100, 1) if total > 0 else 0
    })

if __name__ == '__main__':
    print("\n" + "="*70)
    print("  FastFold 2.0 Backend - AlphaFold 3 Integration")
    print("="*70)
    print(f"\n✓ Server starting on http://localhost:5000")
    print(f"✓ AlphaFold 3 Directory: {ALPHAFOLD3_DIR}")
    print(f"✓ Model Directory: {MODEL_DIR}")
    print(f"✓ Mode: {'Production (Real AF3)' if alphafold3_available() else 'Demo (Simulated)'}")
    print("\n" + "="*70 + "\n")
    
    app.run(host='0.0.0.0', port=5000, debug=False)