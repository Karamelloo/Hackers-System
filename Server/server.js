// ============================================
// MAIN SERVER FILE
// ============================================
// This file creates the web server and handles all requests
// Think of this as the brain that processes everything

const express = require('express');
const cors = require('cors');
const path = require('path');
const db = require('./database'); // Import our database

// ============================================
// CREATE THE SERVER
// ============================================
const app = express();
const PORT = 3000;

// ============================================
// MIDDLEWARE (Helper Tools)
// ============================================
// These help the server understand different types of data

app.use(cors()); // Allows frontend to talk to backend
app.use(express.json()); // Understands JSON data
app.use(express.static(path.join(__dirname, '..', 'public'))); // Serves HTML/CSS/JS files

// ============================================
// HELPER FUNCTIONS
// ============================================

// Get today's date in YYYY-MM-DD format
function getTodayDate() {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0'); // Months are 0-indexed
  const day = String(today.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Get day name (Monday, Tuesday, etc.)
function getDayName(dateString) {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const date = new Date(dateString + 'T00:00:00'); // Add time to avoid timezone issues
  return days[date.getDay()];
}

// ============================================
// API ENDPOINT 1: GET TODAY'S DATA
// ============================================
// URL: GET /api/today
// What it does: Gets or creates today's day record and returns all customers

app.get('/api/today', async (req, res) => {
  const todayDate = getTodayDate();
  const dayName = getDayName(todayDate);

  // First, check if today already exists in database
  db.get('SELECT * FROM days WHERE date = ?', [todayDate], (err, day) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }

    if (day) {
      // Today exists, get all customers and their entries
      getCustomersForDay(day.id, res);
    } else {
      // Today doesn't exist, create it
      db.run('INSERT INTO days (date, day_name) VALUES (?, ?)', [todayDate, dayName], function(err) {
        if (err) {
          return res.status(500).json({ error: err.message });
        }
        
        const newDayId = this.lastID;
        
        // After creating today, check for unpaid customers from yesterday
        rolloverUnpaidCustomers(newDayId, () => {
          getCustomersForDay(newDayId, res);
        });
      });
    }
  });
});

// Helper function to get all customers for a specific day
// Now filters to show only UNPAID (active) customers by default
function getCustomersForDay(dayId, res, includeSettled = false) {
  // Get the day info
  db.get('SELECT * FROM days WHERE id = ?', [dayId], (err, day) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }

    // Get customers for this day - filter by status unless includeSettled is true
    const statusFilter = includeSettled ? '' : " AND status = 'unpaid'";
    const query = `SELECT * FROM customers WHERE day_id = ?${statusFilter} ORDER BY created_at`;
    
    db.all(query, [dayId], (err, customers) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }

      // For each customer, get their entries
      const customersWithEntries = [];
      let processed = 0;

      if (customers.length === 0) {
        return res.json({
          day: day,
          customers: []
        });
      }

      customers.forEach(customer => {
        db.all('SELECT * FROM entries WHERE customer_id = ? ORDER BY timestamp', [customer.id], (err, entries) => {
          if (err) {
            return res.status(500).json({ error: err.message });
          }

          // Calculate total
          const total = entries.reduce((sum, entry) => sum + entry.amount, 0);

          customersWithEntries.push({
            ...customer,
            entries: entries,
            total: total
          });

          processed++;

          // When all customers are processed, send response
          if (processed === customers.length) {
            res.json({
              day: day,
              customers: customersWithEntries
            });
          }
        });
      });
    });
  });
}

// ============================================
// API ENDPOINT 2B: GET SETTLED PAYMENTS FOR A DAY
// ============================================
// URL: GET /api/settled/:date
// What it does: Gets all PAID (settled) customers for a specific date
// IMPORTANT: This must come BEFORE /api/days/:date to avoid route conflicts

app.get('/api/settled/:date', (req, res) => {
  const requestedDate = req.params.date;

  // First, get the day
  db.get('SELECT * FROM days WHERE date = ?', [requestedDate], (err, day) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }

    if (!day) {
      return res.status(404).json({ error: 'Day not found' });
    }

    // NEW: Query payments table efficiently using settled_date
    // Fallback: If settled_date is null (old data), check timestamp range (less accurate but necessary for legacy)
    const query = `
      SELECT p.*, c.name, c.payment_method, c.created_at as customer_created_at 
      FROM payments p
      JOIN customers c ON p.customer_id = c.id
      WHERE p.settled_date = ? 
      OR (p.settled_date IS NULL AND date(p.timestamp, 'unixepoch', 'localtime') = ?)
      OR (p.settled_date IS NULL AND strftime('%Y-%m-%d', p.timestamp) = ?) -- Fallback for some sqlite versions
    `;

    db.all(query, [requestedDate, requestedDate, requestedDate], (err, payments) => {
      if (err) return res.status(500).json({ error: err.message });

      const settledCustomers = [];
      let processed = 0;

      if (payments.length === 0) {
        return res.json({ day: day, settled: [] });
      }

      payments.forEach(payment => {
        // Get entries for details
        db.all('SELECT * FROM entries WHERE customer_id = ?', [payment.customer_id], (err, entries) => {
          if (err) return res.status(500).json({ error: err.message });

          settledCustomers.push({
            id: payment.customer_id,
            name: payment.name,
            total: payment.amount,
            payment_method: payment.method,
            settled_at: payment.timestamp,
            payment_id: payment.id
          });

          processed++;
          if (processed === payments.length) {
            // Sort by settled time descending (most recent first)
            settledCustomers.sort((a, b) => new Date(b.settled_at) - new Date(a.settled_at));
            
            res.json({
              day: day,
              settled: settledCustomers
            });
          }
        });
      });
    });
  });
});

// ============================================
// API ENDPOINT 2C: GET UNPAID PAYMENTS FOR A DAY
// ============================================
// URL: GET /api/unpaid/:date
// What it does: Gets all UNPAID customers for a specific date (Read-Only List)
// ============================================

app.get('/api/unpaid/:date', (req, res) => {
  const requestedDate = req.params.date;

  // First, get the day
  db.get('SELECT * FROM days WHERE date = ?', [requestedDate], (err, day) => {
    if (err) return res.status(500).json({ error: err.message });

    if (!day) return res.status(404).json({ error: 'Day not found' });

    // Get all UNPAID customers for this day
    db.all('SELECT * FROM customers WHERE day_id = ? AND status = ? ORDER BY created_at', 
      [day.id, 'unpaid'], 
      (err, customers) => {
        if (err) return res.status(500).json({ error: err.message });

        // For each customer, get their entries
        const unpaidCustomers = [];
        let processed = 0;

        if (customers.length === 0) {
          return res.json({ day: day, unpaid: [] });
        }

        customers.forEach(customer => {
          db.all('SELECT * FROM entries WHERE customer_id = ? ORDER BY timestamp', [customer.id], (err, entries) => {
            if (err) return res.status(500).json({ error: err.message });

            const total = entries.reduce((sum, entry) => sum + entry.amount, 0);

            unpaidCustomers.push({
              id: customer.id,
              name: customer.name, // Matches structure of settled payments
              total: total,
              created_at: customer.created_at,
              status: 'unpaid',
              entries: entries // Include entries for details
            });

            processed++;
            if (processed === customers.length) {
              res.json({ day: day, unpaid: unpaidCustomers });
            }
          });
        });
      }
    );
  });
});

// ============================================
// API ENDPOINT 2: GET SPECIFIC DAY'S DATA (FIND OR CREATE)
// ============================================
// URL: GET /api/days/:date
// What it does: Gets data for a specific date (e.g., 2026-01-20)
// FIXED: Automatically CREATES the day if it doesn't exist yet.

app.get('/api/days/:date', (req, res) => {
  const requestedDate = req.params.date;

  db.get('SELECT * FROM days WHERE date = ?', [requestedDate], (err, day) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }

    if (day) {
      // Day exists, return data
      getCustomersForDay(day.id, res);
    } else {
      // Day does NOT exist -> CREATE IT
      console.log(`Day ${requestedDate} not found. Creating it automatically...`);
      
      const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const d = new Date(requestedDate);
      const dayName = days[d.getDay()] || 'Unknown'; // Fallback just in case

      db.run('INSERT INTO days (date, day_name) VALUES (?, ?)',
        [requestedDate, dayName],
        function(err) {
          if (err) {
            return res.status(500).json({ error: err.message });
          }
          
          // Successfully created, now fetch and return empty data
          const newDayId = this.lastID;
          getCustomersForDay(newDayId, res);
        }
      );
    }
  });
});

// ============================================
// API ENDPOINT 4: ADD NEW CUSTOMER
// ============================================
// URL: POST /api/customers
// Body: { day_id: 1, name: "John" }
// What it does: Creates a new customer for a specific day

app.post('/api/customers', (req, res) => {
  const { day_id, name } = req.body;

  if (!day_id || !name) {
    return res.status(400).json({ error: 'day_id and name are required' });
  }

  db.run('INSERT INTO customers (day_id, name, status) VALUES (?, ?, ?)', 
    [day_id, name, 'unpaid'], 
    function(err) {
      if (err) {
        return res.status(500).json({ error: err.message });
      }

      res.json({
        id: this.lastID,
        day_id: day_id,
        name: name,
        status: 'unpaid',
        entries: [],
        total: 0
      });
    }
  );
});

// ============================================
// API ENDPOINT 5: ADD AMOUNT ENTRY
// ============================================
// URL: POST /api/entries
// Body: { customer_id: 1, amount: 5.00 }
// What it does: Adds a new amount to a customer

app.post('/api/entries', (req, res) => {
  const { customer_id, amount } = req.body;

  if (!customer_id || amount === undefined) {
    return res.status(400).json({ error: 'customer_id and amount are required' });
  }

  db.run('INSERT INTO entries (customer_id, amount) VALUES (?, ?)', 
    [customer_id, parseFloat(amount)], 
    function(err) {
      if (err) {
        return res.status(500).json({ error: err.message });
      }

      res.json({
        id: this.lastID,
        customer_id: customer_id,
        amount: parseFloat(amount),
        timestamp: new Date().toISOString()
      });
    }
  );
});

// ============================================
// API ENDPOINT 6: MARK CUSTOMER AS PAID
// ============================================
// URL: PUT /api/customers/:id/pay
// Body: { method: "cash" }
// What it does: Marks a customer as paid and records payment

app.put('/api/customers/:id/pay', (req, res) => {
  const customerId = req.params.id;
  const { method } = req.body;

  if (!method || !['cash', 'visa', 'bank_transfer'].includes(method)) {
    return res.status(400).json({ error: 'Valid payment method required (cash, visa, bank_transfer)' });
  }

  // First, get the customer's total
  db.all('SELECT amount FROM entries WHERE customer_id = ?', [customerId], (err, entries) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }

    const total = entries.reduce((sum, entry) => sum + entry.amount, 0);

    // Update customer status
    db.run('UPDATE customers SET status = ?, payment_method = ? WHERE id = ?', 
      ['paid', method, customerId], 
      (err) => {
        if (err) {
          return res.status(500).json({ error: err.message });
        }

        // Calculate settled_date (Local YYYY-MM-DD)
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const d = String(now.getDate()).padStart(2, '0');
        const settledDate = `${y}-${m}-${d}`;

        // Record payment
        db.run('INSERT INTO payments (customer_id, amount, method, settled_date) VALUES (?, ?, ?, ?)', 
          [customerId, total, method, settledDate], 
          function(err) {
            if (err) {
              return res.status(500).json({ error: err.message });
            }

            res.json({
              success: true,
              customer_id: customerId,
              amount: total,
              method: method,
              settled_date: settledDate
            });
          }
        );
      }
    );
  });
});

// ============================================
// API ENDPOINT 7: MARK CUSTOMER AS UNPAID
// ============================================
// URL: PUT /api/customers/:id/unpaid
// What it does: Marks a customer as unpaid (will rollover to next day)

app.put('/api/customers/:id/unpaid', (req, res) => {
  const customerId = req.params.id;

  db.run('UPDATE customers SET status = ?, payment_method = ? WHERE id = ?', 
    ['unpaid', null, customerId], 
    (err) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }

      res.json({
        success: true,
        customer_id: customerId,
        status: 'unpaid'
      });
    }
  );
});

// ============================================
// API ENDPOINT 9: ROLLOVER CUSTOMER (KEEP UNPAID)
// ============================================
// URL: POST /api/customers/:id/rollover
// What it does: Moves a customer to the NEXT DAY
// ============================================

app.post('/api/customers/:id/rollover', (req, res) => {
  const customerId = req.params.id;

  // 1. Get the customer and their current day
  db.get('SELECT c.*, d.date FROM customers c JOIN days d ON c.day_id = d.id WHERE c.id = ?', [customerId], (err, customer) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    // 2. Calculate next day
    const currentDate = new Date(customer.date + 'T00:00:00'); // Ensure logical date matching DB format
    currentDate.setDate(currentDate.getDate() + 1); // Add 1 day
    
    // Format YYYY-MM-DD
    const y = currentDate.getFullYear();
    const m = String(currentDate.getMonth() + 1).padStart(2, '0');
    const d = String(currentDate.getDate()).padStart(2, '0');
    const nextDateStr = `${y}-${m}-${d}`;
    const nextDayName = getDayName(nextDateStr);
    
    // DEBUG LOGGING (MANDATORY)
    console.log('------------------------------------------------');
    console.log('Keep unpaid endpoint hit');
    console.log(`Customer ID: ${customerId}`);
    console.log(`Date Change: ${customer.date} -> ${nextDateStr}`);
    console.log('------------------------------------------------');
    
    // 3. Find or Create Next Day
    db.get('SELECT id FROM days WHERE date = ?', [nextDateStr], (err, nextDay) => {
        if (err) return res.status(500).json({ error: err.message });
        
        const updateCustomerRef = (nId) => {
             // 4. Update Customer to new Day
             db.run('UPDATE customers SET day_id = ?, status = ? WHERE id = ?', 
               [nId, 'unpaid', customerId], 
               (err) => {
                 if (err) return res.status(500).json({ error: err.message });
                 res.json({ success: true, new_date: nextDateStr });
               }
             );
        };

        if (nextDay) {
            updateCustomerRef(nextDay.id);
        } else {
            // Create next day
            db.run('INSERT INTO days (date, day_name) VALUES (?, ?)', [nextDateStr, nextDayName], function(err) {
                 if (err) return res.status(500).json({ error: err.message });
                 updateCustomerRef(this.lastID);
            });
        }
    });
  });
});

// ============================================
// API ENDPOINT 8: DELETE CUSTOMER
// ============================================
// URL: DELETE /api/customers/:id
// What it does: Deletes a customer and all their entries
// SAFETY: Only allows deletion of unpaid customers

app.delete('/api/customers/:id', (req, res) => {
  const customerId = req.params.id;

  // First, check if customer exists and is unpaid
  db.get('SELECT * FROM customers WHERE id = ?', [customerId], (err, customer) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }

    if (!customer) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    // Safety check: Only allow deletion of unpaid customers
    if (customer.status === 'paid') {
      return res.status(403).json({ error: 'Cannot delete settled (paid) customers' });
    }

    // Delete all entries for this customer first
    db.run('DELETE FROM entries WHERE customer_id = ?', [customerId], (err) => {
      if (err) {
        return res.status(500).json({ error: err.message });
      }

      // Then delete the customer
      db.run('DELETE FROM customers WHERE id = ?', [customerId], (err) => {
        if (err) {
          return res.status(500).json({ error: err.message });
        }

        res.json({ 
          success: true, 
          message: 'Customer order deleted successfully',
          customerId: customerId
        });
      });
    });
  });
});

// ============================================
// ROLLOVER UNPAID CUSTOMERS FUNCTION
// ============================================
// This is the magic that carries unpaid customers to the next day

function rolloverUnpaidCustomers(newDayId, callback) {
  // Get yesterday's date
  db.get('SELECT * FROM days WHERE id < ? ORDER BY id DESC LIMIT 1', [newDayId], (err, yesterday) => {
    if (err || !yesterday) {
      // No previous day, just continue
      return callback();
    }

    // Get all unpaid customers from yesterday
    db.all('SELECT * FROM customers WHERE day_id = ? AND status = ?', [yesterday.id, 'unpaid'], (err, unpaidCustomers) => {
      if (err || unpaidCustomers.length === 0) {
        return callback();
      }

      let processed = 0;

      unpaidCustomers.forEach(customer => {
        // Get their total from entries
        db.all('SELECT amount FROM entries WHERE customer_id = ?', [customer.id], (err, entries) => {
          if (err) {
            processed++;
            if (processed === unpaidCustomers.length) callback();
            return;
          }

          const total = entries.reduce((sum, entry) => sum + entry.amount, 0);

          // Create new customer for today
          db.run('INSERT INTO customers (day_id, name, status) VALUES (?, ?, ?)', 
            [newDayId, customer.name, 'unpaid'], 
            function(err) {
              if (err) {
                processed++;
                if (processed === unpaidCustomers.length) callback();
                return;
              }

              const newCustomerId = this.lastID;

              // Add their unpaid total as a single entry
              db.run('INSERT INTO entries (customer_id, amount) VALUES (?, ?)', 
                [newCustomerId, total], 
                (err) => {
                  processed++;
                  if (processed === unpaidCustomers.length) {
                    callback();
                  }
                }
              );
            }
          );
        });
      });
    });
  });
}

// ============================================
// START THE SERVER
// ============================================
app.listen(PORT, () => {
  console.log('');
  console.log('🚀 ========================================');
  console.log('🚀  Café Notebook Server is Running!');
  console.log('🚀 ========================================');
  console.log('');
  console.log(`📍 Server URL: http://localhost:${PORT}`);
  console.log('');
  console.log('📝 To use the app:');
  console.log('   1. Open your web browser');
  console.log(`   2. Go to: http://localhost:${PORT}`);
  console.log('');
  console.log('⏹️  To stop the server: Press Ctrl+C');
  console.log('');
  console.log('✅ Server is ready and waiting for requests...');
  console.log('');
});
