import React, { useState, useEffect, useRef } from 'react';
import {
  Container, AppBar, Toolbar, Typography, Tabs, Tab, Box,
  TextField, Button, Alert, CircularProgress, Paper,
  Card, CardContent, LinearProgress, Chip, IconButton,
  Select, MenuItem, FormControl, InputLabel, Snackbar,
  List, ListItem, ListItemText, ListItemIcon, Divider,
  Switch, Tooltip
} from '@mui/material';
import {
  CloudUpload, Science, History, Settings, Info, PlayArrow,
  CheckCircle, Error, HourglassEmpty, Refresh, Download,
  Code, Biotech, DarkMode,
  LightMode, Clear
} from '@mui/icons-material';

// FIXED: API configuration pointing to correct port
const API_URL = process.env.REACT_APP_API_URL || 'http://localhost:5000/api';

// Tab panel component
function TabPanel({ children, value, index }) {
  return (
    <div hidden={value !== index} style={{ paddingTop: '20px' }}>
      {value === index && <Box>{children}</Box>}
    </div>
  );
}

// Main App Component
function App() {
  // State management
  const [activeTab, setActiveTab] = useState(0);
  const [sequence, setSequence] = useState('');
  const [jobId, setJobId] = useState(null);
  const [jobStatus, setJobStatus] = useState(null);
  const [structure, setStructure] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const [sessionId, setSessionId] = useState(null);
  const [history, setHistory] = useState([]);
  const [darkMode, setDarkMode] = useState(false);
  const [representation, setRepresentation] = useState('cartoon');
  const [colorScheme, setColorScheme] = useState('spectrum');
  const [backendStatus, setBackendStatus] = useState('checking');
  
  const viewerRef = useRef(null);
  const viewerInstance = useRef(null);

  // Initialize session and check backend
  useEffect(() => {
    checkBackendStatus();
    createSession();
    const interval = setInterval(checkBackendStatus, 5000);
    return () => clearInterval(interval);
  }, []);

  // FIXED: Load history when session is created
  useEffect(() => {
    if (sessionId) {
      fetchHistory();
    }
  }, [sessionId]);

  // FIXED: Monitor job status with proper polling
  useEffect(() => {
    if (jobId && jobStatus && (jobStatus.status === 'running' || jobStatus.status === 'pending')) {
      const interval = setInterval(checkJobStatus, 2000);
      return () => clearInterval(interval);
    }
  }, [jobId, jobStatus]);

  // Initialize 3Dmol viewer when structure is loaded
  useEffect(() => {
    if (structure && viewerRef.current) {
      if (!window.$3Dmol) {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/3dmol@2.0.4/build/3Dmol-min.js';
        script.onload = () => initializeViewer();
        document.head.appendChild(script);
      } else {
        initializeViewer();
      }
    }
  }, [structure, representation, colorScheme]);

  const checkBackendStatus = async () => {
    try {
      const response = await fetch(`${API_URL}/health`);
      if (response.ok) {
        setBackendStatus('online');
      } else {
        setBackendStatus('error');
      }
    } catch (err) {
      setBackendStatus('offline');
      setError('Backend connection failed');
    }
  };

  const createSession = async () => {
    try {
      // Check for existing session
      const existingSession = localStorage.getItem('fastfold_session');
      if (existingSession) {
        setSessionId(existingSession);
        return;
      }

      const response = await fetch(`${API_URL}/session/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await response.json();
      setSessionId(data.session_id);
      localStorage.setItem('fastfold_session', data.session_id);
    } catch (err) {
      console.error('Failed to create session:', err);
      // Fallback to default session
      setSessionId('default');
    }
  };

  // FIXED: loadExample now matches backend response format
  const loadExample = async (exampleName) => {
    try {
      const response = await fetch(`${API_URL}/examples`);
      const data = await response.json();
      // Backend returns examples with names: "Insulin", "Lysozyme", "Ubiquitin"
      const example = data[exampleName.toLowerCase()];
      if (example) {
        setSequence(`>${example.name}\n${example.sequence}`);
        setSuccess(`Loaded ${example.name} example`);
      }
    } catch (err) {
      setError('Failed to load example');
    }
  };

  const validateSequence = async () => {
    try {
      // Clean sequence - remove FASTA header
      const cleanSeq = sequence.replace(/^>.*\n/, '').replace(/\s/g, '');
      
      const response = await fetch(`${API_URL}/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sequence: cleanSeq })
      });
      const data = await response.json();
      
      if (!data.valid) {
        throw new Error(`Invalid sequence: Contains invalid characters ${data.invalid_chars.join(', ')}`);
      }
      
      return data;
    } catch (err) {
      throw new Error(err.message || 'Validation failed');
    }
  };

  const submitPrediction = async () => {
    setLoading(true);
    setError(null);

    try {
      // Validate sequence first
      const validation = await validateSequence();
      
      // Extract sequence name from FASTA header or use default
      const lines = sequence.split('\n');
      const name = lines[0].startsWith('>') ? lines[0].substring(1).trim() : 'Protein';
      const cleanSeq = sequence.replace(/^>.*\n/, '').replace(/\s/g, '');

      // Submit prediction job
      const response = await fetch(`${API_URL}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sequence: cleanSeq,
          session_id: sessionId,
          name: name
        })
      });

      if (!response.ok) {
        throw new Error('Failed to submit prediction');
      }

      const data = await response.json();
      setJobId(data.job_id);
      setJobStatus({ status: 'pending', progress: 0 });
      setActiveTab(1); // Switch to monitor tab
      setSuccess('Prediction job submitted!');
      
      // Start monitoring immediately
      setTimeout(() => checkJobStatus(), 1000);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const checkJobStatus = async () => {
    if (!jobId) return;

    try {
      const response = await fetch(`${API_URL}/status/${jobId}`);
      if (!response.ok) {
        throw new Error('Failed to fetch job status');
      }
      
      const data = await response.json();
      setJobStatus(data);

      if (data.status === 'completed') {
        await loadStructure();
        await fetchHistory();
      } else if (data.status === 'failed') {
        setError(data.error || 'Prediction failed');
      }
    } catch (err) {
      console.error('Failed to check job status:', err);
    }
  };

  const loadStructure = async () => {
    if (!jobId) return;

    try {
      const response = await fetch(`${API_URL}/structure/${jobId}`);
      if (!response.ok) {
        throw new Error('Failed to load structure');
      }
      
      const data = await response.json();
      setStructure(data.pdb_data);
      setSuccess('Structure prediction completed!');
    } catch (err) {
      setError('Failed to load structure');
      console.error(err);
    }
  };

  const initializeViewer = () => {
    if (!viewerRef.current || !window.$3Dmol || !structure) return;

    // Clear existing viewer
    viewerRef.current.innerHTML = '';
    
    // Create new viewer - FIXED: Better configuration
    const config = { 
      backgroundColor: darkMode ? '#1e1e1e' : 'white',
      antialias: true
    };
    const viewer = window.$3Dmol.createViewer(viewerRef.current, config);
    
    // Add structure
    viewer.addModel(structure, 'pdb');
    
    // Apply representation
    const style = {};
    switch (representation) {
      case 'cartoon':
        style.cartoon = { color: colorScheme };
        break;
      case 'stick':
        style.stick = { color: colorScheme };
        break;
      case 'sphere':
        style.sphere = { color: colorScheme, radius: 0.5 };
        break;
      case 'surface':
        style.surface = { opacity: 0.8, color: colorScheme };
        break;
      default:
        style.cartoon = { color: colorScheme };
    }
    
    viewer.setStyle({}, style);
    
    // FIXED: Better centering and zoom
    viewer.center();
    viewer.zoomTo();
    viewer.zoom(1.2, 500); // Zoom in more, faster animation
    viewer.render();
    
    // Enable mouse controls
    viewer.enableFog(false);
    
    viewerInstance.current = viewer;
  };

  // FIXED: fetchHistory now uses correct field name
  const fetchHistory = async () => {
    if (!sessionId) return;
    
    try {
      const response = await fetch(`${API_URL}/jobs`);
      if (!response.ok) {
        throw new Error('Failed to fetch history');
      }
      
      const data = await response.json();
      // FIXED: Backend returns 'jobs' not 'history'
      setHistory(data.jobs || []);
    } catch (err) {
      console.error('Failed to fetch history:', err);
    }
  };

  const downloadPDB = () => {
    if (!structure) return;
    const blob = new Blob([structure], { type: 'text/plain' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `structure_${jobId}.pdb`;
    a.click();
    window.URL.revokeObjectURL(url);
  };

  const viewHistoryJob = async (job) => {
    setJobId(job.job_id);
    setJobStatus({ status: job.status, progress: job.progress || 100 });
    setActiveTab(1);
    
    if (job.status === 'completed') {
      await loadStructure();
    }
  };

  return (
    <Box sx={{ 
      minHeight: '100vh', 
      bgcolor: darkMode ? '#121212' : '#f5f5f5',
      transition: 'background-color 0.3s'
    }}>
      {/* Header */}
      <AppBar position="static" sx={{ bgcolor: darkMode ? '#1e1e1e' : '#1976d2' }}>
        <Toolbar>
          <Science sx={{ mr: 2 }} />
          <Typography variant="h6" sx={{ flexGrow: 1 }}>
            FastFold Lite
          </Typography>
          <Chip
            icon={backendStatus === 'online' ? <CheckCircle /> : <Error />}
            label={`Backend: ${backendStatus}`}
            color={backendStatus === 'online' ? 'success' : 'error'}
            sx={{ mr: 2 }}
          />
          <Tooltip title="Toggle theme">
            <IconButton onClick={() => setDarkMode(!darkMode)} color="inherit">
              {darkMode ? <LightMode /> : <DarkMode />}
            </IconButton>
          </Tooltip>
        </Toolbar>
      </AppBar>

      <Container maxWidth="lg" sx={{ mt: 3 }}>
        {/* Tabs */}
        <Paper sx={{ mb: 3 }}>
          <Tabs value={activeTab} onChange={(e, v) => setActiveTab(v)}>
            <Tab icon={<Biotech />} label="Submit" />
            <Tab icon={<HourglassEmpty />} label="Monitor" disabled={!jobId} />
            <Tab icon={<History />} label="History" />
            <Tab icon={<Settings />} label="Settings" />
            <Tab icon={<Info />} label="About" />
          </Tabs>
        </Paper>

        {/* Submit Tab */}
        <TabPanel value={activeTab} index={0}>
          <Paper sx={{ p: 3 }}>
            <Typography variant="h5" gutterBottom>
              Submit Protein Sequence
            </Typography>
            <Typography variant="body2" color="text.secondary" gutterBottom>
              Enter FASTA-formatted sequence to predict 3D structure
            </Typography>

            {error && (
              <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 2 }}>
                {error}
              </Alert>
            )}

            <Box sx={{ mb: 2 }}>
              <Button
                variant="outlined"
                startIcon={<Code />}
                onClick={() => loadExample('Insulin')}
                sx={{ mr: 1 }}
              >
                Load Example (Insulin)
              </Button>
              <Button
                variant="outlined"
                startIcon={<Code />}
                onClick={() => loadExample('Lysozyme')}
                sx={{ mr: 1 }}
              >
                Lysozyme
              </Button>
              <Button
                variant="outlined"
                startIcon={<Code />}
                onClick={() => loadExample('Ubiquitin')}
              >
                Ubiquitin
              </Button>
            </Box>

            <TextField
              fullWidth
              multiline
              rows={10}
              variant="outlined"
              label="FASTA Sequence"
              value={sequence}
              onChange={(e) => setSequence(e.target.value)}
              placeholder=">Protein_name&#10;MALWMRLLPLLA..."
              sx={{ mb: 2, fontFamily: 'monospace' }}
            />

            <Box sx={{ display: 'flex', gap: 2 }}>
              <Button
                variant="contained"
                size="large"
                fullWidth
                startIcon={loading ? <CircularProgress size={20} /> : <PlayArrow />}
                onClick={submitPrediction}
                disabled={loading || !sequence || backendStatus !== 'online'}
              >
                Submit Prediction
              </Button>
              <Button
                variant="outlined"
                startIcon={<Clear />}
                onClick={() => setSequence('')}
              >
                Clear
              </Button>
            </Box>
          </Paper>
        </TabPanel>

        {/* Monitor Tab */}
        <TabPanel value={activeTab} index={1}>
          <Paper sx={{ p: 3, mb: 3 }}>
            <Typography variant="h5" gutterBottom>
              Job Monitor
            </Typography>
            
            {jobStatus && (
              <>
                <Box sx={{ mb: 2 }}>
                  <Chip
                    icon={
                      jobStatus.status === 'completed' ? <CheckCircle /> :
                      jobStatus.status === 'running' ? <HourglassEmpty /> :
                      jobStatus.status === 'failed' ? <Error /> : 
                      <HourglassEmpty />
                    }
                    label={`Status: ${jobStatus.status}`}
                    color={
                      jobStatus.status === 'completed' ? 'success' :
                      jobStatus.status === 'running' ? 'warning' :
                      jobStatus.status === 'failed' ? 'error' : 'default'
                    }
                  />
                  <Typography variant="body2" sx={{ mt: 1 }}>
                    Job ID: {jobId}
                  </Typography>
                </Box>

                {(jobStatus.status === 'running' || jobStatus.status === 'pending') && (
                  <Box sx={{ mb: 2 }}>
                    <Typography variant="body2">{jobStatus.message || 'Processing...'}</Typography>
                    <LinearProgress 
                      variant="determinate" 
                      value={jobStatus.progress || 0} 
                      sx={{ mt: 1 }}
                    />
                    <Typography variant="caption">{jobStatus.progress || 0}%</Typography>
                  </Box>
                )}

                {jobStatus.status === 'completed' && (
                  <Alert severity="success" sx={{ mt: 2 }}>
                    Prediction Complete! View structure below.
                  </Alert>
                )}

                {jobStatus.status === 'failed' && (
                  <Alert severity="error" sx={{ mt: 2 }}>
                    Prediction failed: {jobStatus.error}
                  </Alert>
                )}
              </>
            )}
          </Paper>

          {/* 3D Structure Viewer */}
          {structure && jobStatus?.status === 'completed' && (
            <Paper sx={{ p: 3 }}>
              <Typography variant="h5" gutterBottom>
                3D Structure Viewer
              </Typography>
              
              {/* Controls */}
              <Box sx={{ 
                display: 'flex', 
                gap: 2, 
                mb: 3,
                flexWrap: 'wrap',
                alignItems: 'center'
              }}>
                <FormControl size="small" sx={{ minWidth: 140 }}>
                  <InputLabel>Representation</InputLabel>
                  <Select
                    value={representation}
                    onChange={(e) => setRepresentation(e.target.value)}
                    label="Representation"
                  >
                    <MenuItem value="cartoon">Cartoon</MenuItem>
                    <MenuItem value="stick">Stick</MenuItem>
                    <MenuItem value="sphere">Sphere</MenuItem>
                    <MenuItem value="surface">Surface</MenuItem>
                  </Select>
                </FormControl>
                <FormControl size="small" sx={{ minWidth: 140 }}>
                  <InputLabel>Color Scheme</InputLabel>
                  <Select
                    value={colorScheme}
                    onChange={(e) => setColorScheme(e.target.value)}
                    label="Color Scheme"
                  >
                    <MenuItem value="spectrum">Spectrum</MenuItem>
                    <MenuItem value="chain">By Chain</MenuItem>
                    <MenuItem value="secondary">Secondary Structure</MenuItem>
                  </Select>
                </FormControl>
                <Box sx={{ flexGrow: 1 }} />
                <Button
                  startIcon={<Download />}
                  onClick={downloadPDB}
                  variant="contained"
                  size="small"
                >
                  Download PDB
                </Button>
              </Box>

              {/* Viewer Container */}
              <Box
                ref={viewerRef}
                sx={{
                  width: '100%',
                  height: '600px',
                  bgcolor: darkMode ? '#1e1e1e' : 'white',
                  border: '2px solid',
                  borderColor: darkMode ? '#444' : '#ddd',
                  borderRadius: 2,
                  position: 'relative',
                  overflow: 'hidden',
                  boxShadow: 2
                }}
              />
              
              <Typography variant="caption" color="text.secondary" sx={{ mt: 2, display: 'block' }}>
                💡 <strong>Controls:</strong> Click + drag to rotate | Scroll to zoom | Shift + drag to pan
              </Typography>
            </Paper>
          )}
        </TabPanel>

        {/* History Tab */}
        <TabPanel value={activeTab} index={2}>
          <Paper sx={{ p: 3 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 2 }}>
              <Typography variant="h5">
                Job History
              </Typography>
              <Button startIcon={<Refresh />} onClick={fetchHistory}>
                Refresh
              </Button>
            </Box>

            {history.length > 0 ? (
              <List>
                {history.map((job, index) => (
                  <React.Fragment key={job.job_id}>
                    <ListItem>
                      <ListItemIcon>
                        {job.status === 'completed' ? <CheckCircle color="success" /> :
                         job.status === 'failed' ? <Error color="error" /> :
                         <HourglassEmpty />}
                      </ListItemIcon>
                      <ListItemText
                        primary={job.sequence_name || 'Protein'}
                        secondary={`Job ID: ${job.job_id} | Status: ${job.status} | ${new Date(job.created_at).toLocaleString()}`}
                      />
                      {job.status === 'completed' && (
                        <Button 
                          size="small" 
                          onClick={() => viewHistoryJob(job)}
                        >
                          View
                        </Button>
                      )}
                    </ListItem>
                    {index < history.length - 1 && <Divider />}
                  </React.Fragment>
                ))}
              </List>
            ) : (
              <Typography color="text.secondary">
                No jobs yet. Submit a sequence to get started!
              </Typography>
            )}
          </Paper>
        </TabPanel>

        {/* Settings Tab */}
        <TabPanel value={activeTab} index={3}>
          <Paper sx={{ p: 3 }}>
            <Typography variant="h5" gutterBottom>
              Settings
            </Typography>
            
            <List>
              <ListItem>
                <ListItemText
                  primary="Dark Mode"
                  secondary="Toggle dark/light theme"
                />
                <Switch
                  checked={darkMode}
                  onChange={(e) => setDarkMode(e.target.checked)}
                />
              </ListItem>
              <Divider />
              <ListItem>
                <ListItemText
                  primary="Backend API URL"
                  secondary={API_URL}
                />
              </ListItem>
              <Divider />
              <ListItem>
                <ListItemText
                  primary="Session ID"
                  secondary={sessionId}
                />
              </ListItem>
            </List>
          </Paper>
        </TabPanel>

        {/* About Tab */}
        <TabPanel value={activeTab} index={4}>
          <Paper sx={{ p: 3 }}>
            <Typography variant="h5" gutterBottom>
              About FastFold Lite
            </Typography>
            <Typography paragraph>
              FastFold Lite is a human-centered interface for protein structure prediction,
              designed for COS590 Human-Computer Interaction at Full Sail University.
            </Typography>
            <Typography variant="h6" gutterBottom sx={{ mt: 2 }}>
              HCI Principles Applied:
            </Typography>
            <List>
              <ListItem>
                <ListItemText
                  primary="Visibility of System Status"
                  secondary="Real-time progress indicators and status updates"
                />
              </ListItem>
              <ListItem>
                <ListItemText
                  primary="User Control and Freedom"
                  secondary="Clear navigation, undo actions, and job history"
                />
              </ListItem>
              <ListItem>
                <ListItemText
                  primary="Consistency and Standards"
                  secondary="Material Design principles and familiar UI patterns"
                />
              </ListItem>
              <ListItem>
                <ListItemText
                  primary="Error Prevention"
                  secondary="Input validation and clear error messages"
                />
              </ListItem>
              <ListItem>
                <ListItemText
                  primary="Recognition Rather Than Recall"
                  secondary="Example sequences and visual cues"
                />
              </ListItem>
            </List>
            
            <Typography variant="body2" color="text.secondary" sx={{ mt: 3 }}>
              Version 1.0.0 | Created by Cameron Ashby | October 2025
            </Typography>
          </Paper>
        </TabPanel>
      </Container>

      {/* Success Snackbar */}
      <Snackbar
        open={!!success}
        autoHideDuration={3000}
        onClose={() => setSuccess(null)}
      >
        <Alert severity="success" onClose={() => setSuccess(null)}>
          {success}
        </Alert>
      </Snackbar>
    </Box>
  );
}

export default App;