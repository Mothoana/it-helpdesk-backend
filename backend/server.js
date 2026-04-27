const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const jwt = require('jsonwebtoken');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

// Database connection
const db = mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || 'Mothwana21',
    database: process.env.DB_NAME || 'it_helpdesk_new'
});

db.connect((err) => {
    if (err) {
        console.error('Database connection failed:', err);
        return;
    }
    console.log('✅ Connected to MySQL database');
});

// Test endpoint
app.get('/api/test', (req, res) => {
    res.json({ message: 'IT Helpdesk API is working!' });
});

// Register endpoint
app.post('/api/register', (req, res) => {
    console.log('Registration request:', req.body.username);
    
    const { username, password, email, full_name, department, role } = req.body;
    
    if (!username || !password || !email) {
        return res.status(400).json({ error: 'Username, password, and email are required' });
    }

    const userRole = role === 'staff' ? 'staff' : 'user';
    
    const query = 'INSERT INTO users (username, password, email, full_name, department, role) VALUES (?, ?, ?, ?, ?, ?)';
    db.query(query, [username, password, email, full_name || null, department || null, userRole], (err, result) => {
        if (err) {
            console.error('Database error:', err);
            if (err.code === 'ER_DUP_ENTRY') {
                return res.status(400).json({ error: 'Username or email already exists' });
            }
            return res.status(500).json({ error: 'Registration failed: ' + err.message });
        }
        console.log('✅ User registered successfully:', username);
        res.status(201).json({ message: `User registered successfully as ${userRole === 'staff' ? 'IT Staff' : 'Ministry Staff'}` });
    });
});

// Login endpoint
app.post('/api/login', (req, res) => {
    console.log('Login request for:', req.body.username);
    
    const { username, password } = req.body;
    
    const query = 'SELECT * FROM users WHERE username = ? AND password = ?';
    db.query(query, [username, password], (err, results) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({ error: 'Database error' });
        }
        
        if (results.length === 0) {
            return res.status(401).json({ error: 'Invalid username or password' });
        }
        
        const user = results[0];
        const token = jwt.sign(
            { id: user.id, username: user.username, role: user.role },
            process.env.JWT_SECRET || 'secretkey',
            { expiresIn: '7d' }
        );
        
        console.log('✅ User logged in:', username);
        res.json({
            token,
            user: {
                id: user.id,
                username: user.username,
                role: user.role,
                full_name: user.full_name,
                email: user.email
            }
        });
    });
});

// Middleware to verify token
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    
    if (!token) {
        return res.status(401).json({ error: 'Access token required' });
    }
    
    jwt.verify(token, process.env.JWT_SECRET || 'secretkey', (err, user) => {
        if (err) {
            return res.status(403).json({ error: 'Invalid or expired token' });
        }
        req.user = user;
        next();
    });
};

// ============ CREATE TASK ============
app.post('/api/tasks', authenticateToken, (req, res) => {
    const { title, description, department, priority } = req.body;
    const userId = req.user.id;
    
    if (!title || !description) {
        return res.status(400).json({ error: 'Title and description required' });
    }
    
    const query = 'INSERT INTO tasks (title, description, department, priority, created_by, status) VALUES (?, ?, ?, ?, ?, ?)';
    db.query(query, [title, description, department, priority, userId, 'pending'], (err, result) => {
        if (err) {
            console.error('Error creating task:', err);
            return res.status(500).json({ error: 'Failed to create task' });
        }
        res.status(201).json({ message: 'Task created successfully', taskId: result.insertId });
    });
});

// ============ GET ALL TASKS ============
app.get('/api/tasks', authenticateToken, (req, res) => {
    if (req.user.role === 'staff') {
        const query = `
            SELECT t.*, u.username as created_by_name, u.full_name as created_by_fullname
            FROM tasks t
            JOIN users u ON t.created_by = u.id
            ORDER BY t.created_at DESC
        `;
        db.query(query, (err, results) => {
            if (err) {
                console.error('Error fetching tasks:', err);
                return res.status(500).json({ error: 'Failed to fetch tasks' });
            }
            res.json(results);
        });
    } else {
        const query = `
            SELECT * FROM tasks 
            WHERE created_by = ? 
            ORDER BY created_at DESC
        `;
        db.query(query, [req.user.id], (err, results) => {
            if (err) {
                console.error('Error fetching tasks:', err);
                return res.status(500).json({ error: 'Failed to fetch tasks' });
            }
            res.json(results);
        });
    }
});

// ============ UPDATE TASK ============
app.put('/api/tasks/:id', authenticateToken, (req, res) => {
    const taskId = req.params.id;
    const userId = req.user.id;
    const { title, description, department, priority } = req.body;
    
    console.log('UPDATE request - Task ID:', taskId);
    console.log('UPDATE data:', { title, description, department, priority });
    
    // First check if task exists
    db.query('SELECT * FROM tasks WHERE id = ?', [taskId], (err, results) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({ error: 'Database error' });
        }
        
        if (results.length === 0) {
            return res.status(404).json({ error: 'Task not found' });
        }
        
        const task = results[0];
        
        // Check permission
        if (task.created_by !== userId && req.user.role !== 'staff') {
            return res.status(403).json({ error: 'You can only edit your own tasks' });
        }
        
        // Update the task
        const updateQuery = 'UPDATE tasks SET title = ?, description = ?, department = ?, priority = ? WHERE id = ?';
        db.query(updateQuery, [title, description, department, priority, taskId], (err, result) => {
            if (err) {
                console.error('Update error:', err);
                return res.status(500).json({ error: 'Failed to update task' });
            }
            console.log('Task updated successfully:', taskId);
            res.json({ message: 'Task updated successfully' });
        });
    });
});

// ============ DELETE TASK ============
app.delete('/api/tasks/:id', authenticateToken, (req, res) => {
    const taskId = req.params.id;
    const userId = req.user.id;
    
    console.log('DELETE request - Task ID:', taskId);
    
    // First check if task exists
    db.query('SELECT * FROM tasks WHERE id = ?', [taskId], (err, results) => {
        if (err) {
            console.error('Database error:', err);
            return res.status(500).json({ error: 'Database error' });
        }
        
        if (results.length === 0) {
            return res.status(404).json({ error: 'Task not found' });
        }
        
        const task = results[0];
        
        // Check permission
        if (task.created_by !== userId && req.user.role !== 'staff') {
            return res.status(403).json({ error: 'You can only delete your own tasks' });
        }
        
        // Delete the task
        db.query('DELETE FROM tasks WHERE id = ?', [taskId], (err, result) => {
            if (err) {
                console.error('Delete error:', err);
                return res.status(500).json({ error: 'Failed to delete task' });
            }
            console.log('Task deleted successfully:', taskId);
            res.json({ message: 'Task deleted successfully' });
        });
    });
});

// ============ START TASK (Staff only) ============
app.put('/api/tasks/:id/start', authenticateToken, (req, res) => {
    if (req.user.role !== 'staff') {
        return res.status(403).json({ error: 'Only IT staff can start tasks' });
    }
    
    const taskId = req.params.id;
    
    db.query('UPDATE tasks SET status = "in_progress", updated_at = NOW() WHERE id = ?', [taskId], (err, result) => {
        if (err) {
            console.error('Error starting task:', err);
            return res.status(500).json({ error: 'Failed to start task' });
        }
        res.json({ message: 'Task started successfully' });
    });
});

// ============ COMPLETE TASK (Staff only) ============
app.put('/api/tasks/:id/complete', authenticateToken, (req, res) => {
    if (req.user.role !== 'staff') {
        return res.status(403).json({ error: 'Only IT staff can complete tasks' });
    }
    
    const taskId = req.params.id;
    const { solution_notes } = req.body;
    
    db.query('UPDATE tasks SET status = "done", solution_notes = ?, updated_at = NOW() WHERE id = ?', [solution_notes, taskId], (err, result) => {
        if (err) {
            console.error('Error completing task:', err);
            return res.status(500).json({ error: 'Failed to complete task' });
        }
        res.json({ message: 'Task completed successfully' });
    });
});

// ============ GET STATISTICS ============
app.get('/api/stats', authenticateToken, (req, res) => {
    if (req.user.role !== 'staff') {
        return res.status(403).json({ error: 'Access denied' });
    }
    
    const query = `
        SELECT 
            COUNT(*) as total,
            SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
            SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) as in_progress,
            SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) as done
        FROM tasks
    `;
    
    db.query(query, (err, results) => {
        if (err) {
            console.error('Error fetching stats:', err);
            return res.status(500).json({ error: 'Failed to fetch statistics' });
        }
        res.json(results[0]);
    });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
    console.log(`✅ Server running on port ${PORT}`);
    console.log(`📍 API URL: http://localhost:${PORT}`);
});