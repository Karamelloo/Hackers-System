// ============================================
// FRONTEND JAVASCRIPT
// ============================================
// This file makes the web page interactive
// It talks to the backend server to get and save data

// ============================================
// GLOBAL VARIABLES
// ============================================
let currentDayData = null; // Stores the current day's data
let currentCustomerId = null; // Stores which customer we're working with
let currentViewMode = 'active'; // 'active' or 'settled'
let currentDate = null; // Currently selected date
let allCustomers = []; // Store all customers for search filtering
let allSettledPayments = []; // Store all settled payments for search filtering
let allUnpaidPayments = []; // Store all unpaid payments for search filtering (NEW)
let currentSettledSort = null; // Track current sort option for settled payments
let currentUnpaidSort = null; // Track current sort option for unpaid payments (NEW)

// ============================================
// API BASE URL
// ============================================
const API_URL = 'http://localhost:3000/api';

// ============================================
// WHEN PAGE LOADS
// ============================================
document.addEventListener('DOMContentLoaded', () => {
  // Load today's data
  loadToday();

  // Set up button click handlers
  setupEventListeners();
});

// ============================================
// SETUP EVENT LISTENERS
// ============================================
function setupEventListeners() {
  // Add customer button
  document.getElementById('add-customer-btn').addEventListener('click', addCustomer);

  // Live search on customer name input
  document.getElementById('customer-name-input').addEventListener('input', filterCustomers);

  // Settled payments search
  document.getElementById('settled-search-input').addEventListener('input', filterSettledPayments);

  // Settled sort button
  document.getElementById('settled-sort-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    toggleSettledSortMenu();
  });

  // Settled sort options
  document.querySelectorAll('.sort-option').forEach(option => {
    option.addEventListener('click', (e) => {
      const sortType = e.target.dataset.sort;
      applySortToSettledPayments(sortType);
    });
  });

  // Close sort menu when clicking outside
  document.addEventListener('click', (e) => {
    if (sortSection && !sortSection.contains(e.target)) {
      sortMenu.classList.remove('active');
    }
    
    // Unpaid Sort Menu Close
    const unpaidSortSection = document.getElementById('unpaid-sort-section');
    const unpaidSortMenu = document.getElementById('unpaid-sort-menu');
    if (unpaidSortSection && !unpaidSortSection.contains(e.target)) {
      unpaidSortMenu.classList.remove('active');
    }
  });

  // Unpaid Search/Sort Listeners
  document.getElementById('unpaid-search-input').addEventListener('input', filterUnpaidPayments);
  
  document.getElementById('unpaid-sort-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('unpaid-sort-menu').classList.toggle('active');
  });

  document.querySelectorAll('.unpaid-sort-option').forEach(option => {
    option.addEventListener('click', (e) => {
      const sortType = e.target.dataset.sort;
      applySortToUnpaidPayments(sortType);
    });
  });

  // Allow pressing Enter to add customer
  document.getElementById('customer-name-input').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      addCustomer();
    }
  });

  // Navigation buttons
  document.getElementById('today-btn').addEventListener('click', loadToday);
  document.getElementById('today-btn').addEventListener('click', loadToday);
  document.getElementById('settled-btn').addEventListener('click', showSettledPayments);
  document.getElementById('unpaid-btn').addEventListener('click', showUnpaidPayments); // New Button Listener

  // Calendar picker
  document.getElementById('calendar-picker').addEventListener('change', handleCalendarChange);

  // Payment modal buttons
  document.querySelectorAll('.payment-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const method = e.target.dataset.method;
      confirmPayment(method);
    });
  });

  document.getElementById('cancel-payment-btn').addEventListener('click', closePaymentModal);

  // Amount modal buttons
  document.getElementById('confirm-amount-btn').addEventListener('click', confirmAmount);
  document.getElementById('cancel-amount-btn').addEventListener('click', closeAmountModal);

  // Allow pressing Enter to add amount
  document.getElementById('amount-input').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      confirmAmount();
    }
  });
}

// ============================================
// LOAD TODAY'S DATA
// ============================================
// ============================================
// CENTRAL DATA LOADING LOGIC (SINGLE SOURCE OF TRUTH)
// ============================================
async function loadCurrentView() {
  if (!currentDate) {
    currentDate = normalizeDate(new Date());
  } else {
    currentDate = normalizeDate(currentDate);
  }

  // Update calendar display and picker to match current date
  updateCalendarDisplay(currentDate);
  document.getElementById('calendar-picker').value = currentDate;
  
  // Update view mode indicator UI
  updateViewModeIndicator();

  // Show Loading state without destroying DOM elements
  const container = document.getElementById('customers-container');
  const emptyState = document.getElementById('empty-state');
  
  // Remove existing cards, but KEEP empty-state
  document.querySelectorAll('.customer-card').forEach(c => c.remove());
  
  if (emptyState) {
    emptyState.style.display = 'block';
    emptyState.innerHTML = '<p>⏳ Loading data...</p>';
  }

  try {
    let url;
    // Determine Endpoint
    if (currentViewMode === 'settled') {
      url = `${API_URL}/settled/${currentDate}`;
    } else if (currentViewMode === 'unpaid') {
      url = `${API_URL}/unpaid/${currentDate}`;
    } else {
      currentViewMode = 'active'; // Safety fallback
      url = `${API_URL}/days/${currentDate}`;
    }

    console.log(`loadCurrentView: Fetching ${currentViewMode} for ${currentDate}`);

    const response = await fetch(url);
    
    // Handle 404 (Day not found = Empty State)
    if (response.status === 404) {
      console.log('Day not found (404) - treating as empty.');
      
      // Manually set empty states since we have no data object
      if (currentViewMode === 'settled') {
         displaySettledPayments([]); 
      } else if (currentViewMode === 'unpaid') {
         displayUnpaidPayments([]);
      } else {
         // Active
         currentDayData = { day: { date: currentDate, day_name: getLocalDayName(currentDate) }, customers: [] };
         displayDayData(currentDayData);
      }
      return;
    }

    if (!response.ok) {
        throw new Error(`Server status: ${response.status}`);
    }

    const data = await response.json();

    // Route Data to Display Function
    if (currentViewMode === 'settled') {
      displaySettledPayments(data.settled || []);
    } else if (currentViewMode === 'unpaid') {
      displayUnpaidPayments(data.unpaid || []);
    } else {
      currentDayData = data;
      displayDayData(data);
    }
    
    // Always update counts if possible (simplified for now)
    updateSettledCount(currentDate);

  } catch (error) {
    console.error('loadCurrentView Error:', error);
    emptyState.innerHTML = `<p>❌ Error loading data.</p><p>${error.message}</p>`;
    emptyState.style.display = 'block';
  }
}

// Wrappers for Navigation
async function loadToday() {
  const today = new Date();
  currentDate = formatDateForInput(today);
  currentViewMode = 'active'; // Default to active when clicking Today
  await loadCurrentView();
}

async function loadDay(date) {
  // Legacy support or direct calls
  currentDate = date;
  // Preserve view mode if called directly, or default to active? 
  // User asked to respect view mode. 
  // But wait, "loadDay" usually implies loading active customers?
  // Let's make it just set date and load current view.
  await loadCurrentView();
}

// ============================================
// DATE NORMALIZATION HELPER (CRITICAL)
// ============================================
function normalizeDate(dateInput) {
  if (!dateInput) return formatDateForInput(new Date());
  
  if (typeof dateInput === 'string') {
    // Already formatted?
    if (dateInput.match(/^\d{4}-\d{2}-\d{2}$/)) return dateInput;
    // Attempt parse
    const d = new Date(dateInput);
    if (isNaN(d.getTime())) return formatDateForInput(new Date());
    return formatDateForInput(d);
  }
  
  if (dateInput instanceof Date) {
     return formatDateForInput(dateInput);
  }
  
  return formatDateForInput(new Date());
}

// Helper: Format Date Object to Local YYYY-MM-DD
function formatDateForInput(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Helper to get day name client-side if needed
function getLocalDayName(dateString) {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const date = new Date(dateString + 'T00:00:00');
  return days[date.getDay()];
}

// ============================================
// DISPLAY DAY DATA ON PAGE
// ============================================
function displayDayData(data) {
  // Update header
  document.getElementById('current-date').textContent = data.day.date;
  document.getElementById('current-day').textContent = data.day.day_name;

  // Store all customers for search
  allCustomers = data.customers;

  // Clear search input
  document.getElementById('customer-name-input').value = '';
  document.getElementById('search-info').style.display = 'none';

  // Display customers
  const container = document.getElementById('customers-container');
  const emptyState = document.getElementById('empty-state');

  console.log('Displaying Day Data:', data);

  if (data.customers.length === 0) {
    // FIX: Explicitly set the empty message so it doesn't get stuck on "Loading..."
    emptyState.innerHTML = '<p>📝 No customers yet for this date.</p><p>Add your first customer above!</p>';
    emptyState.style.display = 'block';
    // Remove any existing customer cards
    document.querySelectorAll('.customer-card').forEach(card => card.remove());
  } else {
    emptyState.style.display = 'none';
    displayCustomers(data.customers);
  }
}

// ============================================
// DISPLAY CUSTOMERS
// ============================================
function displayCustomers(customers) {
  const container = document.getElementById('customers-container');

  // Remove old customer cards
  document.querySelectorAll('.customer-card').forEach(card => card.remove());

  // Create new customer cards
  customers.forEach(customer => {
    const card = createCustomerCard(customer);
    container.appendChild(card);
  });
}

// ============================================
// CREATE CUSTOMER CARD
// ============================================
function createCustomerCard(customer) {
  const card = document.createElement('div');
  card.className = `customer-card ${customer.status}`;

  // Customer header (name and status)
  const header = document.createElement('div');
  header.className = 'customer-header';

  const name = document.createElement('div');
  name.className = 'customer-name';
  name.textContent = customer.name;

  const status = document.createElement('div');
  status.className = `customer-status ${customer.status}`;
  status.textContent = customer.status === 'paid' 
    ? `✅ Paid - ${formatPaymentMethod(customer.payment_method)}` 
    : '❌ Unpaid';

  header.appendChild(name);
  header.appendChild(status);

  // Add 3-dot menu for unpaid customers only
  if (customer.status === 'unpaid') {
    const menuBtn = document.createElement('button');
    menuBtn.className = 'menu-btn';
    menuBtn.textContent = '⋮';
    menuBtn.onclick = (e) => {
      e.stopPropagation();
      toggleCustomerMenu(customer.id);
    };

    const menu = document.createElement('div');
    menu.className = 'customer-menu';
    menu.id = `menu-${customer.id}`;

    const deleteItem = document.createElement('div');
    deleteItem.className = 'menu-item delete';
    deleteItem.textContent = '🗑️ Delete Customer Order';
    deleteItem.onclick = (e) => {
      e.stopPropagation();
      deleteCustomerOrder(customer);
    };

    menu.appendChild(deleteItem);
    header.appendChild(menuBtn);
    header.appendChild(menu);
  }

  card.appendChild(header);

  // Customer info row - horizontal layout with entries and total
  const infoRow = document.createElement('div');
  infoRow.className = 'customer-info-row';

  // Creation timestamp
  const createdTime = document.createElement('div');
  createdTime.className = 'customer-created-time';
  createdTime.textContent = `Added: ${formatDateTime(customer.created_at)}`;
  infoRow.appendChild(createdTime);

  // Entries list (horizontal)
  if (customer.entries.length > 0) {
    const entriesList = document.createElement('div');
    entriesList.className = 'entries-list';

    customer.entries.forEach(entry => {
      const entryItem = document.createElement('div');
      entryItem.className = 'entry-item';

      const amount = document.createElement('span');
      amount.className = 'entry-amount';
      amount.textContent = `$${entry.amount.toFixed(2)}`;

      const time = document.createElement('span');
      time.className = 'entry-time';
      time.textContent = formatTime(entry.timestamp);

      entryItem.appendChild(amount);
      entryItem.appendChild(time);
      entriesList.appendChild(entryItem);
    });

    infoRow.appendChild(entriesList);
  }

  // Total
  const total = document.createElement('div');
  total.className = 'customer-total';
  total.textContent = `Total: $${customer.total.toFixed(2)}`;
  infoRow.appendChild(total);

  card.appendChild(infoRow);

  // Action buttons (only if unpaid)
  if (customer.status === 'unpaid') {
    const actions = document.createElement('div');
    actions.className = 'customer-actions';

    const addAmountBtn = document.createElement('button');
    addAmountBtn.className = 'action-btn add-amount-btn';
    addAmountBtn.textContent = '➕ Add Amount';
    addAmountBtn.onclick = () => showAmountModal(customer);

    const markPaidBtn = document.createElement('button');
    markPaidBtn.className = 'action-btn mark-paid-btn';
    markPaidBtn.textContent = '✅ Mark as Paid';
    markPaidBtn.onclick = () => showPaymentModal(customer);

    const markUnpaidBtn = document.createElement('button');
    markUnpaidBtn.className = 'action-btn mark-unpaid-btn';
    markUnpaidBtn.textContent = '❌ Keep Unpaid';
    markUnpaidBtn.onclick = () => markAsUnpaid(customer);

    actions.appendChild(addAmountBtn);
    actions.appendChild(markPaidBtn);
    actions.appendChild(markUnpaidBtn);
    card.appendChild(actions);
  }

  return card;
}

// ============================================
// ADD NEW CUSTOMER
// ============================================
async function addCustomer() {
  const input = document.getElementById('customer-name-input');
  const name = input.value.trim();

  if (!name) {
    alert('Please enter a customer name!');
    return;
  }

  try {
    const response = await fetch(`${API_URL}/customers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        day_id: currentDayData.day.id,
        name: name
      })
    });

    const newCustomer = await response.json();

    // Clear input
    input.value = '';

    // Switch to active view to show new customer
    await switchToActiveView();
  } catch (error) {
    console.error('Error adding customer:', error);
    alert('Error adding customer!');
  }
}

// ============================================
// SHOW AMOUNT MODAL
// ============================================
function showAmountModal(customer) {
  currentCustomerId = customer.id;
  document.getElementById('amount-customer-name').textContent = `Adding amount for: ${customer.name}`;
  document.getElementById('amount-input').value = '';
  document.getElementById('amount-modal').classList.add('active');
  document.getElementById('amount-input').focus();
}

// ============================================
// CLOSE AMOUNT MODAL
// ============================================
function closeAmountModal() {
  document.getElementById('amount-modal').classList.remove('active');
  currentCustomerId = null;
}

// ============================================
// CONFIRM AMOUNT
// ============================================
async function confirmAmount() {
  const input = document.getElementById('amount-input');
  const amount = parseFloat(input.value);

  if (!amount || amount <= 0) {
    alert('Please enter a valid amount!');
    return;
  }

  try {
    const response = await fetch(`${API_URL}/entries`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        customer_id: currentCustomerId,
        amount: amount
      })
    });

    await response.json();

    // Close modal and reload
    closeAmountModal();
    await switchToActiveView();
  } catch (error) {
    console.error('Error adding amount:', error);
    alert('Error adding amount!');
  }
}

// ============================================
// SHOW PAYMENT MODAL
// ============================================
function showPaymentModal(customer) {
  currentCustomerId = customer.id;
  document.getElementById('payment-modal').classList.add('active');
}

// ============================================
// CLOSE PAYMENT MODAL
// ============================================
function closePaymentModal() {
  document.getElementById('payment-modal').classList.remove('active');
  currentCustomerId = null;
}

// ============================================
// CONFIRM PAYMENT
// ============================================
async function confirmPayment(method) {
  try {
    const response = await fetch(`${API_URL}/customers/${currentCustomerId}/pay`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        method: method
      })
    });

    await response.json();

    // Close modal and reload
    closePaymentModal();
    await switchToActiveView();
  } catch (error) {
    console.error('Error marking as paid:', error);
    alert('Error marking as paid!');
  }
}

// ============================================
// MARK AS UNPAID (KEEP UNPAID)
// ============================================
// ============================================
// MARK AS UNPAID (KEEP UNPAID)
// ============================================
// ============================================
// MARK AS UNPAID (KEEP UNPAID - ROLLOVER)
// ============================================
async function markAsUnpaid(customer) {
  // 1. CONFIRMATION POPUP (Mandatory)
  const confirmed = confirm("Confirm: Carry this unpaid order to the next day?");

  // 2. IF CANCELLED: DO NOTHING
  if (!confirmed) return;

  try {
    console.log(`Rolling over customer ${customer.id} to next day`);
    
    // Find button for feedback (optional but helpful)
    const btn = document.querySelector(`#menu-${customer.id}`).parentNode.querySelector('.mark-unpaid-btn');
    if (btn) btn.textContent = '⏳ Moving...';

    // 3. CALL BACKEND API (POST /rollover)
    const response = await fetch(`${API_URL}/customers/${customer.id}/rollover`, {
      method: 'POST', // Changed to POST as it's an action, not just a status update
      headers: {
        'Content-Type': 'application/json'
      }
    });

    if (!response.ok) {
        throw new Error(`Server returned ${response.status}`);
    }

    const data = await response.json();
    console.log('Rollover success:', data);
    
    // 4. RELOAD DATA (Return to active view)
    await switchToActiveView();
    
  } catch (error) {
    console.error('Error rolling over customer:', error);
    alert('Error moving customer: ' + error.message);
    // Reset button text if failed
    const btn = document.querySelector(`#menu-${customer.id}`).parentNode.querySelector('.mark-unpaid-btn');
    if (btn) btn.textContent = '❌ Retry';
  }
}

// ============================================
// TOGGLE CUSTOMER MENU
// ============================================
function toggleCustomerMenu(customerId) {
  // Close all other menus first
  document.querySelectorAll('.customer-menu').forEach(menu => {
    if (menu.id !== `menu-${customerId}`) {
      menu.classList.remove('active');
    }
  });

  // Toggle this menu
  const menu = document.getElementById(`menu-${customerId}`);
  if (menu) {
    menu.classList.toggle('active');
  }
}

// Close menus when clicking outside
document.addEventListener('click', (e) => {
  if (!e.target.closest('.menu-btn') && !e.target.closest('.customer-menu')) {
    document.querySelectorAll('.customer-menu').forEach(menu => {
      menu.classList.remove('active');
    });
  }
});

// ============================================
// TOGGLE SETTLED SORT MENU
// ============================================
function toggleSettledSortMenu() {
  const menu = document.getElementById('settled-sort-menu');
  menu.classList.toggle('active');
}

// ============================================
// APPLY SORT TO SETTLED PAYMENTS
// ============================================
function applySortToSettledPayments(sortType) {
  currentSettledSort = sortType;
  
  // Update active indicator
  document.querySelectorAll('.sort-option').forEach(opt => {
    opt.classList.remove('active');
  });
  document.querySelector(`[data-sort="${sortType}"]`).classList.add('active');
  
  // Close menu
  document.getElementById('settled-sort-menu').classList.remove('active');
  
  // Sort the current settled payments array
  const sorted = [...allSettledPayments];
  
  switch(sortType) {
    case 'name-asc':
      sorted.sort((a, b) => a.name.localeCompare(b.name));
      break;
    case 'name-desc':
      sorted.sort((a, b) => b.name.localeCompare(a.name));
      break;
    case 'time-asc':
      sorted.sort((a, b) => new Date(a.settled_at + 'Z') - new Date(b.settled_at + 'Z'));
      break;
    case 'time-desc':
      sorted.sort((a, b) => new Date(b.settled_at + 'Z') - new Date(a.settled_at + 'Z'));
      break;
    case 'amount-asc':
      sorted.sort((a, b) => a.total - b.total);
      break;
    case 'amount-desc':
      sorted.sort((a, b) => b.total - a.total);
      break;
  }
  
  // Re-display with sorted data
  displaySettledPayments(sorted);
}

// ============================================
// DELETE CUSTOMER ORDER
// ============================================
async function deleteCustomerOrder(customer) {
  // Close the menu
  const menu = document.getElementById(`menu-${customer.id}`);
  if (menu) {
    menu.classList.remove('active');
  }

  // Show custom delete modal
  const modal = document.getElementById('delete-modal');
  const customerNameEl = document.getElementById('delete-customer-name');
  const detailsList = document.getElementById('delete-details-list');
  
  // Set customer name
  customerNameEl.textContent = customer.name;
  
  // Build details list
  detailsList.innerHTML = `
    <li>Customer: ${customer.name}</li>
    <li>Total: $${customer.total.toFixed(2)}</li>
    <li>All associated amounts (${customer.entries.length} ${customer.entries.length === 1 ? 'entry' : 'entries'})</li>
  `;
  
  // Show modal
  modal.style.display = 'flex';
  
  // Return a promise that resolves when user confirms or cancels
  return new Promise((resolve) => {
    const confirmBtn = document.getElementById('delete-confirm-btn');
    const cancelBtn = document.getElementById('delete-cancel-btn');
    
    // Handle confirm
    const handleConfirm = async () => {
      cleanup();
      modal.style.display = 'none';
      
      try {
        const response = await fetch(`${API_URL}/customers/${customer.id}`, {
          method: 'DELETE'
        });

        const data = await response.json();

        if (response.status === 403) {
          alert('Cannot delete settled (paid) customers!');
          return;
        }

        if (!response.ok) {
          throw new Error(data.error || 'Failed to delete customer');
        }

        // Always switch to active view after delete to ensure clean state
        // (Even if we were in Settled view, forcing Active is safer as requested)
        await switchToActiveView();
      } catch (error) {
        console.error('Error deleting customer:', error);
        alert('Error deleting customer order!');
      }
    };
    
    // Handle cancel
    const handleCancel = () => {
      cleanup();
      modal.style.display = 'none';
      resolve(false);
    };
    
    // Cleanup function to remove event listeners
    const cleanup = () => {
      confirmBtn.removeEventListener('click', handleConfirm);
      cancelBtn.removeEventListener('click', handleCancel);
    };
    
    // Add event listeners
    confirmBtn.addEventListener('click', handleConfirm);
    cancelBtn.addEventListener('click', handleCancel);
    
    // Close on background click
    modal.onclick = (e) => {
      if (e.target === modal) {
        handleCancel();
      }
    };
  });
}

// ============================================
// LIVE CUSTOMER SEARCH/FILTER
// ============================================
function filterCustomers() {
  const searchTerm = document.getElementById('customer-name-input').value.trim().toLowerCase();
  const searchInfo = document.getElementById('search-info');
  
  if (!searchTerm) {
    // No search term - show all customers
    displayCustomers(allCustomers);
    searchInfo.style.display = 'none';
    return;
  }

  // Filter customers by name
  const filtered = allCustomers.filter(customer => 
    customer.name.toLowerCase().includes(searchTerm)
  );

  // Display filtered results
  displayCustomers(filtered);

  // Show search info
  searchInfo.textContent = `Showing ${filtered.length} of ${allCustomers.length} customers`;
  searchInfo.style.display = 'block';
}

// ============================================
// FILTER SETTLED PAYMENTS (SEARCH)
// ============================================
function filterSettledPayments() {
  const searchTerm = document.getElementById('settled-search-input').value.trim().toLowerCase();
  const searchInfo = document.getElementById('settled-search-info');
  
  if (!searchTerm) {
    // No search term - show all settled payments
    displaySettledPaymentsList(allSettledPayments);
    searchInfo.style.display = 'none';
    return;
  }

  // Filter settled payments by name
  const filtered = allSettledPayments.filter(payment => 
    payment.name.toLowerCase().includes(searchTerm)
  );

  // Display filtered results
  displaySettledPaymentsList(filtered);

  // Show search info
  searchInfo.textContent = `Showing ${filtered.length} of ${allSettledPayments.length} settled payments`;
  searchInfo.style.display = 'block';
}

// Helper function to display settled payments list
function displaySettledPaymentsList(payments) {
  const container = document.getElementById('customers-container');
  const emptyState = document.getElementById('empty-state');

  // Remove existing cards
  document.querySelectorAll('.customer-card').forEach(card => card.remove());

  if (payments.length === 0) {
    emptyState.innerHTML = '<p>🔍 No settled payments match your search.</p><p>Try a different search term.</p>';
    emptyState.style.display = 'block';
    return;
  }

  emptyState.style.display = 'none';

  payments.forEach(payment => {
    const card = createSettledPaymentCard(payment);
    container.appendChild(card);
  });
}

// ============================================
// HANDLE CALENDAR CHANGE
// ============================================
async function handleCalendarChange(e) {
  const selectedDate = e.target.value;
  if (!selectedDate) return;

  currentDate = normalizeDate(selectedDate);
  // No need to manually reset view mode, keep what we have
  await loadCurrentView();
}

// ============================================
// SHOW SETTLED PAYMENTS
// ============================================
// ============================================
// SHOW SETTLED PAYMENTS
// ============================================
async function showSettledPayments() {
  if (!currentDate) {
    currentDate = formatDateForInput(new Date());
  }

  currentViewMode = 'settled';
  await loadCurrentView();
}

// ============================================
// DISPLAY SETTLED PAYMENTS
// ============================================
function displaySettledPayments(settled) {
  const container = document.getElementById('customers-container');
  const emptyState = document.getElementById('empty-state');

  // Store settled payments for search filtering
  allSettledPayments = settled;

  // Clear active customer search
  document.getElementById('customer-name-input').value = '';
  document.getElementById('search-info').style.display = 'none';

  // Clear settled search
  document.getElementById('settled-search-input').value = '';
  document.getElementById('settled-search-info').style.display = 'none';

  // Show settled search section
  document.getElementById('settled-search-section').style.display = 'block';

  console.log('Displaying Settled Payments:', settled);

  // Remove existing cards
  document.querySelectorAll('.customer-card').forEach(card => card.remove());

  if (settled.length === 0) {
    // FIX: Explicitly set the empty message
    emptyState.innerHTML = '<p>💰 No settled payments for this date.</p><p>Click "Today" to return to active customers.</p>';
    emptyState.style.display = 'block';
    return;
  }

  emptyState.style.display = 'none';

  settled.forEach(payment => {
    const card = createSettledPaymentCard(payment);
    container.appendChild(card);
  });
}

// ============================================
// CREATE SETTLED PAYMENT CARD
// ============================================
function createSettledPaymentCard(payment) {
  const card = document.createElement('div');
  card.className = 'customer-card paid';

  // Header
  const header = document.createElement('div');
  header.className = 'customer-header';

  const name = document.createElement('div');
  name.className = 'customer-name';
  name.textContent = payment.name;

  const status = document.createElement('div');
  status.className = 'customer-status paid';
  status.textContent = `✅ Paid - ${formatPaymentMethod(payment.payment_method)}`;

  header.appendChild(name);
  header.appendChild(status);
  card.appendChild(header);

  // Info row
  const infoRow = document.createElement('div');
  infoRow.className = 'customer-info-row';

  const settledTime = document.createElement('div');
  settledTime.className = 'customer-created-time';
  settledTime.textContent = `Settled: ${formatDateTime(payment.settled_at)}`;
  infoRow.appendChild(settledTime);

  const total = document.createElement('div');
  total.className = 'customer-total';
  total.textContent = `Total: $${payment.total.toFixed(2)}`;
  infoRow.appendChild(total);

  card.appendChild(infoRow);

  return card;
}

// ============================================
// UPDATE VIEW MODE INDICATOR
// ============================================
function updateViewModeIndicator() {
  const text = document.getElementById('view-mode-text');
  const indicator = document.getElementById('view-mode-indicator');
  const addSection = document.querySelector('.add-customer-section');
  
  // Hide all specific search/sort sections first
  document.getElementById('settled-search-section').style.display = 'none';
  document.getElementById('unpaid-search-section').style.display = 'none';
  document.getElementById('search-info').style.display = 'none';

  // Highlight active nav button
  document.getElementById('today-btn').classList.remove('active-nav');
  document.getElementById('settled-btn').classList.remove('active-nav');
  document.getElementById('unpaid-btn').classList.remove('active-nav');

  if (currentViewMode === 'settled') {
    text.textContent = 'View: Settled Payments';
    indicator.className = 'view-mode-indicator settled-mode';
    document.getElementById('settled-btn').classList.add('active-nav');
    // Show settled search
    document.getElementById('settled-search-section').style.display = 'block';
    if (addSection) addSection.style.display = 'none';
  } else if (currentViewMode === 'unpaid') {
    text.textContent = 'View: Unpaid Customer List';
    indicator.className = 'view-mode-indicator unpaid-mode';
    document.getElementById('unpaid-btn').classList.add('active-nav');
    // Show unpaid search
    document.getElementById('unpaid-search-section').style.display = 'block';
    if (addSection) addSection.style.display = 'none';
  } else {
    // ACTIVE CUSTOMERS (Default)
    text.textContent = 'View: Active Customers';
    indicator.className = 'view-mode-indicator'; // Default style
    document.getElementById('today-btn').classList.add('active-nav');
    
    // Show add customer section
    if (addSection) addSection.style.display = 'flex';
  }
}

// ============================================
// UPDATE SETTLED COUNT BADGE
// ============================================
async function updateSettledCount(date) {
  try {
    const response = await fetch(`${API_URL}/settled/${date}`);
    const data = await response.json();
    
    const badge = document.getElementById('settled-count');
    if (data.settled && data.settled.length > 0) {
      badge.textContent = data.settled.length;
    } else {
      badge.textContent = '';
    }
  } catch (error) {
    console.error('Error updating settled count:', error);
  }
}

// ============================================
// HELPER FUNCTIONS
// ============================================

// Format payment method for display
function formatPaymentMethod(method) {
  if (!method) return '';
  
  const methods = {
    'cash': 'Cash',
    'visa': 'Visa',
    'bank_transfer': 'Bank Transfer'
  };
  
  return methods[method] || method;
}

// Format timestamp for display (converts UTC to local time)
function formatTime(timestamp) {
  // SQLite stores timestamps in UTC format without 'Z' suffix
  // We need to append 'Z' to tell JavaScript it's UTC, then it will convert to local time
  const utcTimestamp = timestamp.includes('Z') ? timestamp : timestamp + 'Z';
  const date = new Date(utcTimestamp);
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

// Format date and time for customer creation (converts UTC to local time)
function formatDateTime(timestamp) {
  // SQLite stores timestamps in UTC format without 'Z' suffix
  // We need to append 'Z' to tell JavaScript it's UTC, then it will convert to local time
  const utcTimestamp = timestamp.includes('Z') ? timestamp : timestamp + 'Z';
  const date = new Date(utcTimestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${minutes}`;
}

// Format date for input field (YYYY-MM-DD)
function formatDateForInput(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Update the calendar display text (MM/DD/YYYY)
function updateCalendarDisplay(dateString) {
  if (!dateString) return;
  const [year, month, day] = dateString.split('-');
  const formattedDate = `${month}/${day}/${year}`;
  const display = document.getElementById('calendar-date-display');
  if (display) {
    display.textContent = formattedDate;
  }
}

// ============================================
// SHOW UNPAID PAYMENTS (NEW FEATURE)
// ============================================
async function showUnpaidPayments() {
  if (!currentDate) {
    currentDate = formatDateForInput(new Date());
  }

  currentViewMode = 'unpaid';
  await loadCurrentView();
}

// DISPLAY UNPAID PAYMENTS
function displayUnpaidPayments(unpaid) {
  const container = document.getElementById('customers-container');
  const emptyState = document.getElementById('empty-state');
  
  // Show Unpaid Search Section, Hide others
  document.getElementById('settled-search-section').style.display = 'none';
  document.getElementById('unpaid-search-section').style.display = 'block';
  
  // Store for filtering
  allUnpaidPayments = unpaid;

  // Clear Cards
  document.querySelectorAll('.customer-card').forEach(card => card.remove());

  if (unpaid.length === 0) {
    emptyState.innerHTML = '<p>⚠️ No unpaid payments for this date.</p><p>Great job collecting!</p>';
    emptyState.style.display = 'block';
    return;
  }

  emptyState.style.display = 'none';

  unpaid.forEach(customer => {
    // Create Read-Only Card (reuse settled card logic essentially, or create new)
    // We can reuse createSettledPaymentCard logic but adapt it ensuring it shows "Unpaid"
    // Or create a dedicated createUnpaidReadonlyCard
    const card = createUnpaidReadonlyCard(customer);
    container.appendChild(card);
  });
}

// CREATE UNPAID READ-ONLY CARD
function createUnpaidReadonlyCard(customer) {
  const card = document.createElement('div');
  card.className = 'customer-card unpaid'; // Force unpaid style
  // We can add a special class for readonly differentiation if needed

  const header = document.createElement('div');
  header.className = 'customer-header';

  const name = document.createElement('div');
  name.className = 'customer-name';
  name.textContent = customer.name;

  const status = document.createElement('div');
  status.className = 'customer-status unpaid';
  status.textContent = '⚠️ Unpaid';

  header.appendChild(name);
  header.appendChild(status);
  card.appendChild(header);

  // Info Row
  const infoRow = document.createElement('div');
  infoRow.className = 'customer-info-row';

  const timeDiv = document.createElement('div');
  timeDiv.className = 'customer-created-time';
  timeDiv.textContent = `Created: ${formatTime(customer.created_at)}`; // Assuming formatTime uses local
  infoRow.appendChild(timeDiv);

  const total = document.createElement('div');
  total.className = 'customer-total';
  total.textContent = `Total: $${customer.total.toFixed(2)}`;
  infoRow.appendChild(total);

  card.appendChild(infoRow);
  
  // NO ACTIONS - Read Only

  return card;
}

// FILTER UNPAID PAYMENTS
function filterUnpaidPayments() {
  const searchTerm = document.getElementById('unpaid-search-input').value.trim().toLowerCase();
  const searchInfo = document.getElementById('unpaid-search-info');
  
  if (!searchTerm) {
    displayUnpaidListOnly(allUnpaidPayments);
    searchInfo.style.display = 'none';
    return;
  }

  const filtered = allUnpaidPayments.filter(p => p.name.toLowerCase().includes(searchTerm));
  displayUnpaidListOnly(filtered);
  
  searchInfo.textContent = `Showing ${filtered.length} of ${allUnpaidPayments.length}`;
  searchInfo.style.display = 'block';
}

function displayUnpaidListOnly(list) {
   const container = document.getElementById('customers-container');
   document.querySelectorAll('.customer-card').forEach(c => c.remove());
   
   if (list.length === 0) {
       document.getElementById('empty-state').style.display = 'block';
       document.getElementById('empty-state').innerHTML = '<p>No matching unpaid records.</p>';
       return;
   }
   document.getElementById('empty-state').style.display = 'none';
   list.forEach(c => container.appendChild(createUnpaidReadonlyCard(c)));
}

// SORT UNPAID PAYMENTS
function applySortToUnpaidPayments(sortType) {
  currentUnpaidSort = sortType;
  
  // Highlight active option
  document.querySelectorAll('.unpaid-sort-option').forEach(opt => {
    opt.classList.remove('active');
  });
  document.querySelector(`.unpaid-sort-option[data-sort="${sortType}"]`).classList.add('active');
  
  // Close menu
  document.getElementById('unpaid-sort-menu').classList.remove('active');
  
  // Sort
  const sorted = [...allUnpaidPayments];
  switch(sortType) {
    case 'name-asc': sorted.sort((a,b) => a.name.localeCompare(b.name)); break;
    case 'name-desc': sorted.sort((a,b) => b.name.localeCompare(a.name)); break;
    case 'time-asc': sorted.sort((a,b) => new Date(a.created_at) - new Date(b.created_at)); break;
    case 'time-desc': sorted.sort((a,b) => new Date(b.created_at) - new Date(a.created_at)); break;
    case 'amount-asc': sorted.sort((a,b) => a.total - b.total); break;
    case 'amount-desc': sorted.sort((a,b) => b.total - a.total); break;
  }
  
  displayUnpaidListOnly(sorted);
}

// ============================================
// ============================================
// HELPER: SWITCH TO ACTIVE VIEW (Post-Mutation)
// ============================================
// STRICT RULE: After any mutation (add, pay, delete), 
// we MUST return to the Active Customers view to prevent state bugs.
async function switchToActiveView() {
  console.log('Mutation complete. Switching to Active View.');
  
  // Ensure date is normalized even here
  currentDate = normalizeDate(currentDate || new Date());

  // Force active mode
  currentViewMode = 'active';
  
  // Reload data
  await loadCurrentView();
}
