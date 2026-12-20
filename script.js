

document.addEventListener("copy", function (event) {
    const selection = window.getSelection();
    const selectedText = selection.toString();

    if (!selectedText || !event.clipboardData) return;

    const detailView = document.getElementById("emailDetailView");
const inbox = document.getElementById("emailList");
const deadlineView = document.getElementById("deadlineView");

    const selectedNode = selection.anchorNode;
    const selectedElement = selectedNode
        ? (selectedNode.nodeType === 1
            ? selectedNode
            : selectedNode.parentElement)
        : null;

        if (
    selectedElement &&
    (
        detailView.contains(selectedElement) ||
        inbox.contains(selectedElement) ||
        deadlineView.contains(selectedElement)
    )
)
   {
        event.preventDefault();

        const masked = "*".repeat(selectedText.length);

        event.clipboardData.setData("text/plain", masked);
        event.clipboardData.setData(
            "text/html",
            "<span>" + masked + "</span>"
        );
    }
}, true);


let emails = [];
let emailsAreLoading = false;
let inboxUnreadCount = 0;

// Load real emails from Gmail


let emailLoadRequest = 0;

// Load real emails from Gmail
async function loadGmailEmails() {
    const folderToLoad = currentFolder;
    const requestId = ++emailLoadRequest;
    emailsAreLoading = true;

    // Keep old content in memory, but show a loading message.
    emailList.style.visibility = "hidden";
    emptyMessage.textContent = `Loading ${folderToLoad}...`;
    emptyMessage.style.display = "block";

    try {
        const response = await fetch(
            `/api/emails?folder=${encodeURIComponent(folderToLoad)}`,
            { credentials: "same-origin" }
        );

        const result = await response.json();

        if (!response.ok) {
            throw new Error(
                result.message || `Gmail request failed: ${response.status}`
            );
        }

        if (!Array.isArray(result)) {
            throw new Error("Gmail returned an unexpected response.");
        }

        // Ignore an older request if the user has switched folders.
        if (requestId !== emailLoadRequest || folderToLoad !== currentFolder) {
            return false;
        }

        emails = result.map(email => ({
            id: email.id,
            draftId: email.draftId || null,
            sender: email.from || "Unknown sender",
            email: email.from || "",
            subject: email.subject || "(No subject)",
            preview: email.snippet || "",
            date: email.date || "",
            folder: email.folder || folderToLoad,
            category: email.category || "Primary",
            starred: email.starred || false,
            read: !email.unread
        }));

        emailsAreLoading = false;
        emailList.style.visibility = "visible";
        displayEmails();

        return true;

    } catch (error) {
        if (requestId !== emailLoadRequest) {
            return false;
        }

        console.error("Gmail loading error:", error);
emailsAreLoading = false;
        emailList.style.visibility = "hidden";
        emptyMessage.textContent =
            `Could not load ${folderToLoad}. Please try Refresh.`;
        emptyMessage.style.display = "block";

        return false;
    }
}



let currentFolder = "Inbox";
let currentCategory = "Primary";

const emailList = document.getElementById("emailList");
const emptyMessage = document.getElementById("emptyMessage");
const searchInput = document.getElementById("searchInput");
const composeWindow = document.getElementById("composeWindow");
const settingsPanel = document.getElementById("settingsPanel");

// DISPLAY EMAILS

function displayEmails() {
    emailList.innerHTML = "";

    let filteredEmails = emails.filter(email => {
        // Only apply category filtering inside Inbox
        let categoryMatch =
            currentFolder !== "Inbox" ||
            email.category === currentCategory;

        let searchText = searchInput.value.toLowerCase();

        let searchMatch =
            email.sender.toLowerCase().includes(searchText) ||
            email.subject.toLowerCase().includes(searchText) ||
            email.preview.toLowerCase().includes(searchText) ||
            email.email.toLowerCase().includes(searchText);

        return categoryMatch && searchMatch;
    });

    filteredEmails.forEach(email => {
        let row = document.createElement("div");

        row.className = "email-row";

        if (email.read) {
            row.classList.add("read");
        }

        row.innerHTML = `
            <input type="checkbox" class="email-checkbox"
                aria-label="Select email">

            <button class="email-star ${email.starred ? "starred" : ""}"
                title="Star">
                ${email.starred ? "★" : "☆"}
            </button>

            <span class="material-symbols-rounded email-important">
                label_important
            </span>

            <span class="email-sender"></span>

            <span class="email-subject">
                <span class="subject-text"></span>
                <small class="preview-text"></small>
            </span>

            <span class="email-date"></span>
        `;

        row.querySelector(".email-sender").textContent = email.sender;
        row.querySelector(".subject-text").textContent = email.subject;
        row.querySelector(".preview-text").textContent = " - " + email.preview;
        row.querySelector(".email-date").textContent = email.date;

        row.querySelector(".email-star").addEventListener("click", event => {
            event.stopPropagation();
            email.starred = !email.starred;
            displayEmails();
        });

        row.addEventListener("click", event => {
            if (event.target.type === "checkbox") return;
            openEmail(email);
        });

        emailList.appendChild(row);
    });

   if (emailsAreLoading) {
    emptyMessage.textContent = `Loading ${currentFolder}...`;
    emptyMessage.style.display = "block";
} else {
    emptyMessage.textContent = "No emails found.";
    emptyMessage.style.display =
        filteredEmails.length === 0 ? "block" : "none";
}

   if (currentFolder === "Inbox") {
    inboxUnreadCount = emails.filter(email =>
        !email.read
    ).length;
}

document.getElementById("inboxCount").textContent =
    inboxUnreadCount;
}

// OPEN EMAIL IN GMAIL STYLE VIEW



function openEmail(email) {
    currentOpenedEmail = email;
    email.read = true;
    displayEmails();

    emailList.style.display = "none";
    emptyMessage.style.display = "none";

    document.querySelectorAll(".category-tabs").forEach(tab => {
        tab.style.display = "none";
    });

    const detailView = document.getElementById("emailDetailView");
    detailView.hidden = false;

    // Display original email information
    document.getElementById("detailSubject").textContent =
        email.subject;

    document.getElementById("detailSender").textContent =
        email.sender;

    document.getElementById("detailEmail").textContent =
        email.email;

    document.getElementById("detailDate").textContent =
        email.date;

    document.getElementById("detailAvatar").textContent =
        email.sender.charAt(0).toUpperCase();

    document.getElementById("detailBody").textContent =
        email.body || email.preview;
}

// SIDEBAR FOLDERS

document.querySelectorAll(".nav-item[data-folder]").forEach(button => {
    button.addEventListener("click", async () => {
        currentFolder = button.dataset.folder;

        document.querySelectorAll(".nav-item").forEach(item => {
            item.classList.remove("active");
        });

        button.classList.add("active");

        showEmailView();
        await loadGmailEmails();
    });
});

// CATEGORY TABS

document.querySelectorAll(".category").forEach(button => {
  button.addEventListener("click", () => {
    currentCategory = button.dataset.category;

    document.querySelectorAll(".category").forEach(item => {
      item.classList.remove("active");
    });

    button.classList.add("active");
    currentFolder = "Inbox";
    displayEmails();
  });
});

// SEARCH

searchInput.addEventListener("input", displayEmails);

// MORE FOLDERS

document.getElementById("moreBtn").addEventListener("click", () => {
  document.getElementById("moreFolders").classList.toggle("show");

  const icon = document.querySelector("#moreBtn .material-symbols-rounded");
  icon.textContent =
    document.getElementById("moreFolders").classList.contains("show")
      ? "expand_less"
      : "expand_more";
});

// SIDEBAR COLLAPSE

document.getElementById("menuBtn").addEventListener("click", () => {
  document.getElementById("sidebar").classList.toggle("collapsed");
});

// COMPOSE

document.getElementById("composeBtn").addEventListener("click", () => {
  composeWindow.classList.add("show");
  document.getElementById("recipient").focus();
});

document.getElementById("closeCompose").addEventListener("click", () => {
  composeWindow.classList.remove("show");
});

document.getElementById("minimizeCompose").addEventListener("click", () => {
  composeWindow.classList.toggle("minimized");
});


// REAL GMAIL API SEND

document.getElementById("sendBtn").addEventListener("click", async () => {
  const recipient = document.getElementById("recipient").value.trim();
  const subject = document.getElementById("subject").value.trim();
  const message = document.getElementById("messageBody").value.trim();

  if (!recipient || !subject || !message) {
    alert("Please complete the recipient, subject and message.");
    return;
  }

  const sendButton = document.getElementById("sendBtn");

  sendButton.disabled = true;
  sendButton.textContent = "Sending...";

  try {
    const response = await fetch("/api/send", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      credentials: "same-origin",
      body: JSON.stringify({
        to: recipient,
        subject: subject,
        body: message
      })
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.message || "Email sending failed.");
    }

    alert("Email sent successfully!");

    document.getElementById("recipient").value = "";
    document.getElementById("subject").value = "";
    document.getElementById("messageBody").value = "";

    composeWindow.classList.remove("show");

  } catch (error) {
    alert("Could not send email: " + error.message);
  } finally {
    sendButton.disabled = false;
    sendButton.textContent = "Send";
  }
});




// SETTINGS PANEL

document.getElementById("settingsBtn").addEventListener("click", () => {
  settingsPanel.classList.add("open");
});

document.getElementById("closeSettings").addEventListener("click", () => {
  settingsPanel.classList.remove("open");
});

// LIGHT AND DARK THEME

document.querySelectorAll(".theme-choice").forEach(button => {
  button.addEventListener("click", () => {
    const theme = button.dataset.theme;

    document.body.classList.toggle("dark", theme === "dark");

    document.querySelectorAll(".theme-choice").forEach(item => {
      item.classList.remove("selected");
    });

    button.classList.add("selected");
  });
});

// DENSITY

document.querySelectorAll(".density-choice").forEach(button => {
  button.addEventListener("click", () => {
    const density = button.dataset.density;

    document.body.classList.toggle("compact", density === "compact");

    document.querySelectorAll(".density-choice").forEach(item => {
      item.classList.remove("selected");
    });

    button.classList.add("selected");
  });
});

// INBOX TYPE

document.getElementById("inboxType").addEventListener("change", event => {
  let type = event.target.value;

  if (type === "Important first") {
    alert("Important first layout selected (demo setting).");
  } else if (type === "Unread first") {
    alert("Unread first layout selected (demo setting).");
  } else if (type === "Starred first") {
    alert("Starred first layout selected (demo setting).");
  }
});

// REFRESH
document.getElementById("refreshBtn").addEventListener("click", async () => {
    await loadGmailEmails();
});

// SELECT ALL

document.getElementById("selectAll").addEventListener("change", event => {
  document.querySelectorAll(".email-checkbox").forEach(checkbox => {
    checkbox.checked = event.target.checked;
  });
});

// INITIAL DISPLAY
loadGmailEmails();
 // =====================================
 // EMAIL DEADLINE TRACKER
 // =====================================

let savedDeadlines = [];
let currentDeadlineFilter = "All";

// Open the Deadline Tracker
const deadlinesBtn = document.getElementById("deadlinesBtn");
const deadlineView = document.getElementById("deadlineView");

function showDeadlineTracker() {
    deadlineView.hidden = false;

    emailList.style.display = "none";
    emptyMessage.style.display = "none";
    document.getElementById("emailDetailView").hidden = true;

    document.querySelectorAll(".category-tabs").forEach(tab => {
        tab.style.display = "none";
    });

    document.querySelectorAll(".nav-item").forEach(item => {
        item.classList.remove("active");
    });

    deadlinesBtn.classList.add("active");

    loadDeadlines();
}

// Return to normal email view
function showEmailView() {
    deadlineView.hidden = true;
    emailList.style.display = "";
    document.getElementById("emailDetailView").hidden = true;
    
    document.querySelectorAll(".category-tabs").forEach(tab => {
        tab.style.display = "";
    });

    deadlinesBtn.classList.remove("active");
    displayEmails();
}

// Connect sidebar button
deadlinesBtn.addEventListener("click", showDeadlineTracker);



// Return to email view when a category is selected
document.querySelectorAll(".category").forEach(button => {
    button.addEventListener("click", showEmailView);
});


// LOAD SAVED DEADLINES
async function loadDeadlines() {
    try {
        const response = await fetch("/api/deadlines");

        if (!response.ok) {
            throw new Error("Could not load deadlines.");
        }

        savedDeadlines = await response.json();
        renderDeadlines();

    } catch (error) {
        alert(error.message);
    }
}


// GET TODAY'S LOCAL DATE
function getTodayDate() {
    const today = new Date();

    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, "0");
    const day = String(today.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}


// FIND DEADLINE STATUS
function getDeadlineStatus(deadline) {
    if (deadline.completed) {
        return "Completed";
    }

    if (deadline.dueDate < getTodayDate()) {
        return "Overdue";
    }

    return "Upcoming";
}


// DISPLAY DEADLINES
function renderDeadlines() {
    const deadlineList = document.getElementById("deadlineList");

    deadlineList.innerHTML = "";

    const upcoming = savedDeadlines.filter(
        item => getDeadlineStatus(item) === "Upcoming"
    ).length;

    const overdue = savedDeadlines.filter(
        item => getDeadlineStatus(item) === "Overdue"
    ).length;

    const completed = savedDeadlines.filter(
        item => getDeadlineStatus(item) === "Completed"
    ).length;

    document.getElementById("upcomingCount").textContent = upcoming;
    document.getElementById("overdueCount").textContent = overdue;
    document.getElementById("completedCount").textContent = completed;

    const filteredDeadlines = savedDeadlines.filter(item => {
        if (currentDeadlineFilter === "All") return true;

        return getDeadlineStatus(item) === currentDeadlineFilter;
    });

    if (filteredDeadlines.length === 0) {
        const empty = document.createElement("div");
        empty.className = "deadline-empty";

        empty.innerHTML = `
            <span class="material-symbols-rounded">event_available</span>
            <h3>No deadlines found</h3>
            <p>Add a deadline to start tracking your important dates.</p>
        `;

        deadlineList.appendChild(empty);
        return;
    }

    filteredDeadlines.forEach(deadline => {
        const card = document.createElement("div");
        card.className = "deadline-card";

        const main = document.createElement("div");
        main.className = "deadline-card-main";

        const title = document.createElement("h3");
        title.textContent = deadline.title;

        const date = document.createElement("p");
        date.textContent = "Due date: " + deadline.dueDate;

        const status = document.createElement("span");
        status.className = "deadline-status";
        status.textContent = getDeadlineStatus(deadline);

        main.appendChild(title);
        main.appendChild(date);
        main.appendChild(status);

        if (deadline.sourceSubject) {
            const source = document.createElement("p");
            source.textContent = "Email: " + deadline.sourceSubject;
            main.appendChild(source);
        }

        const actions = document.createElement("div");
        actions.className = "deadline-card-actions";

        if (!deadline.completed) {
            const completeBtn = document.createElement("button");
            completeBtn.textContent = "Complete";

            completeBtn.addEventListener("click", () => {
                updateDeadline(deadline.id, { completed: true });
            });

            actions.appendChild(completeBtn);
        }

        const editBtn = document.createElement("button");
        editBtn.textContent = "Edit";

        editBtn.addEventListener("click", () => {
            editDeadline(deadline);
        });

        actions.appendChild(editBtn);

        const deleteBtn = document.createElement("button");
        deleteBtn.textContent = "Delete";

        deleteBtn.addEventListener("click", () => {
            deleteDeadline(deadline.id);
        });

        actions.appendChild(deleteBtn);

        card.appendChild(main);
        card.appendChild(actions);

        deadlineList.appendChild(card);
    });
}


// ADD A DEADLINE
document.getElementById("addDeadlineBtn").addEventListener("click", async () => {
    const title = prompt("Enter your deadline title:");

    if (!title || !title.trim()) return;

    const dueDate = prompt("Enter the due date (YYYY-MM-DD):");

    if (!dueDate) return;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
        Number.isNaN(Date.parse(dueDate)) ||
        new Date(dueDate).toISOString().slice(0, 10) !== dueDate) {
        alert("Please enter a valid date in YYYY-MM-DD format.");
        return;
    }

    try {
        const response = await fetch("/api/deadlines", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                title: title.trim(),
                dueDate: dueDate
            })
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message || "Could not save deadline.");
        }

        await loadDeadlines();
        alert("Deadline added successfully!");

    } catch (error) {
        alert(error.message);
    }
});


// EDIT A DEADLINE
async function editDeadline(deadline) {
    const newTitle = prompt("Edit deadline title:", deadline.title);

    if (!newTitle || !newTitle.trim()) return;

    const newDate = prompt(
        "Edit due date (YYYY-MM-DD):",
        deadline.dueDate
    );

    if (!newDate) return;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate) ||
        Number.isNaN(Date.parse(newDate)) ||
        new Date(newDate).toISOString().slice(0, 10) !== newDate) {
        alert("Please enter a valid date in YYYY-MM-DD format.");
        return;
    }

    await updateDeadline(deadline.id, {
        title: newTitle.trim(),
        dueDate: newDate
    });
}


// UPDATE A DEADLINE
async function updateDeadline(id, changes) {
    try {
        const response = await fetch(`/api/deadlines/${id}`, {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(changes)
        });

        if (!response.ok) {
            throw new Error("Could not update deadline.");
        }

        await loadDeadlines();

    } catch (error) {
        alert(error.message);
    }
}


// DELETE A DEADLINE
async function deleteDeadline(id) {
    if (!confirm("Are you sure you want to delete this deadline?")) {
        return;
    }

    try {
        const response = await fetch(`/api/deadlines/${id}`, {
            method: "DELETE"
        });

        if (!response.ok) {
            throw new Error("Could not delete deadline.");
        }

        await loadDeadlines();

    } catch (error) {
        alert(error.message);
    }
}


// DEADLINE FILTER TABS
document.querySelectorAll(".deadline-tab").forEach(button => {
    button.addEventListener("click", () => {
        currentDeadlineFilter = button.dataset.deadlineFilter;

        document.querySelectorAll(".deadline-tab").forEach(tab => {
            tab.classList.remove("active");
        });

        button.classList.add("active");

        renderDeadlines();
    });
});


// =====================================
// AUTOMATIC EMAIL DEADLINE DETECTION
// =====================================

let detectedSuggestions = [];

// Convert date into YYYY-MM-DD
function makeValidDate(year, month, day) {
    const date = new Date(Date.UTC(year, month - 1, day));

    if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
    ) {
        return null;
    }

    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// Find deadline date in email
function findEmailDeadline(email) {
    const text = `${email.subject || ""} ${email.body || ""}`;

    const monthNames = [
        "january", "february", "march", "april",
        "may", "june", "july", "august",
        "september", "october", "november", "december"
    ];

    const patterns = [
        { regex: /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/gi, type: 1 },
        { regex: /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?[,]?\s+(20\d{2})\b/gi, type: 2 },
        { regex: /\b(\d{1,2})(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December)[,]?\s+(20\d{2})\b/gi, type: 3 },
        { regex: /\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/g, type: 4 }
    ];

    const deadlineWords =
        /\b(deadline|due|submit|submission|by|before|no later than|payment|assignment|exam|register|registration|expires?|complete|project)\b/i;

    for (const item of patterns) {
        item.regex.lastIndex = 0;
        let match;

        while ((match = item.regex.exec(text)) !== null) {
            const start = match.index;
            const context = text.slice(
                Math.max(0, start - 90),
                Math.min(text.length, start + match[0].length + 90)
            );

            if (!deadlineWords.test(context)) continue;

            let year, month, day;

            if (item.type === 1) {
                year = Number(match[1]);
                month = Number(match[2]);
                day = Number(match[3]);
            } else if (item.type === 2) {
                month = monthNames.indexOf(match[1].toLowerCase()) + 1;
                day = Number(match[2]);
                year = Number(match[3]);
            } else if (item.type === 3) {
                day = Number(match[1]);
                month = monthNames.indexOf(match[2].toLowerCase()) + 1;
                year = Number(match[3]);
            } else {
                day = Number(match[1]);
                month = Number(match[2]);
                year = Number(match[3]);
            }

            const dueDate = makeValidDate(year, month, day);

            if (dueDate) return dueDate;
        }
    }

    return null;
}


// SCAN GMAIL
document.getElementById("scanEmailsBtn").addEventListener("click", scanEmailsForDeadlines);

async function scanEmailsForDeadlines() {
    const button = document.getElementById("scanEmailsBtn");

    button.disabled = true;
    button.textContent = "Scanning emails...";

    try {
        const response = await fetch("/api/emails/deadline-scan", {
            credentials: "same-origin"
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message || "Could not scan Gmail.");
        }

        detectedSuggestions = [];

        for (const email of result.emails || []) {
            const dueDate = findEmailDeadline(email);

            if (!dueDate) continue;

            const alreadySaved = savedDeadlines.some(item =>
                item.sourceMessageId === email.id &&
                item.dueDate === dueDate
            );

            if (alreadySaved) continue;

            const alreadySuggested = detectedSuggestions.some(item =>
                item.sourceMessageId === email.id &&
                item.dueDate === dueDate
            );

            if (alreadySuggested) continue;

            detectedSuggestions.push({
                title: email.subject || "Email deadline",
                dueDate,
                sourceMessageId: email.id,
                sourceSubject: email.subject || "Email deadline",
                sender: email.from || "Unknown sender"
            });
        }

        renderDetectedSuggestions();

        document.getElementById("detectedSuggestionsSection").hidden = false;

        if (detectedSuggestions.length === 0) {
            document.getElementById("detectedSuggestionsList").textContent =
                "No new deadlines detected in your latest " +
                result.total + " inbox emails.";
        } else {
            alert(detectedSuggestions.length +
                " possible deadline(s) found! Review them in your tracker.");
        }

    } catch (error) {
        alert("Email scan failed: " + error.message);
    } finally {
        button.disabled = false;
        button.innerHTML =
            '<span class="material-symbols-rounded">manage_search</span> Scan Emails';
    }
}


// DISPLAY SUGGESTIONS
function renderDetectedSuggestions() {
    const container = document.getElementById("detectedSuggestionsList");
    container.innerHTML = "";

    detectedSuggestions.forEach((suggestion, index) => {
        const card = document.createElement("div");
        card.className = "detected-suggestion-card";

        const info = document.createElement("div");
        info.className = "detected-suggestion-info";

        const title = document.createElement("h4");
        title.textContent = suggestion.title;

        const date = document.createElement("p");
        date.textContent = "Detected date: " + suggestion.dueDate;

        const sender = document.createElement("p");
        sender.textContent = "From: " + suggestion.sender;

        info.append(title, date, sender);

        const actions = document.createElement("div");
        actions.className = "detected-suggestion-actions";

        const confirmButton = document.createElement("button");
        confirmButton.className = "suggestion-confirm";
        confirmButton.textContent = "Confirm";
        confirmButton.addEventListener("click", () => {
            confirmDetectedDeadline(index);
        });

        const editButton = document.createElement("button");
        editButton.className = "suggestion-edit";
        editButton.textContent = "Edit";
        editButton.addEventListener("click", () => {
            editDetectedDeadline(index);
        });

        const ignoreButton = document.createElement("button");
        ignoreButton.className = "suggestion-ignore";
        ignoreButton.textContent = "Ignore";
        ignoreButton.addEventListener("click", () => {
            ignoreDetectedDeadline(index);
        });

        actions.append(confirmButton, editButton, ignoreButton);
        card.append(info, actions);
        container.appendChild(card);
    });
}


// CONFIRM DEADLINE
async function confirmDetectedDeadline(index) {
    const suggestion = detectedSuggestions[index];

    if (!suggestion) return;

    await saveDetectedDeadline(
        suggestion,
        suggestion.title,
        suggestion.dueDate
    );
}


// EDIT DEADLINE
async function editDetectedDeadline(index) {
    const suggestion = detectedSuggestions[index];

    if (!suggestion) return;

    const title = prompt("Edit deadline title:", suggestion.title);
    if (!title || !title.trim()) return;

    const dueDate = prompt("Edit due date (YYYY-MM-DD):", suggestion.dueDate);
    if (!dueDate) return;

    if (
        !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
        Number.isNaN(Date.parse(dueDate)) ||
        new Date(dueDate).toISOString().slice(0, 10) !== dueDate
    ) {
        alert("Please enter a valid date.");
        return;
    }

    await saveDetectedDeadline(suggestion, title.trim(), dueDate);
}


// SAVE TO DEADLINE TRACKER
async function saveDetectedDeadline(suggestion, title, dueDate) {
    try {
        const response = await fetch("/api/deadlines", {
            method: "POST",
            credentials: "same-origin",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                title,
                dueDate,
                sourceMessageId: suggestion.sourceMessageId,
                sourceSubject: suggestion.sourceSubject
            })
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message || "Could not save deadline.");
        }

        detectedSuggestions = detectedSuggestions.filter(
            item => item.sourceMessageId !== suggestion.sourceMessageId
        );

        await loadDeadlines();
        renderDetectedSuggestions();

        alert("Deadline saved successfully!");

    } catch (error) {
        alert(error.message);
    }
}


// IGNORE SUGGESTION
function ignoreDetectedDeadline(index) {
    detectedSuggestions.splice(index, 1);
    renderDetectedSuggestions();
}

// CURRENT OPEN EMAIL
let currentOpenedEmail = null;

// Perform Gmail email actions
async function performEmailAction(action) {
    if (!currentOpenedEmail || !currentOpenedEmail.id) {
        alert("Please open an email first.");
        return;
    }

    try {
        const response = await fetch(
            `/api/emails/${currentOpenedEmail.id}/action`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                credentials: "same-origin",
                body: JSON.stringify({ action })
            }
        );

      const responseText = await response.text();

let result;

try {
    result = JSON.parse(responseText);
} catch (error) {
    console.error("Server returned HTML or invalid JSON:", responseText);
    throw new Error(
        `Server returned HTML instead of JSON. HTTP status: ${response.status}. Check the server route.`
    );
}

if (!response.ok) {
    throw new Error(result.error || "Action failed");
}

       currentOpenedEmail = null;

// Restore the email list and hide the detail view
showEmailView();

const loaded = await loadGmailEmails();

if (loaded) {
    alert("Email action completed successfully.");
} else {
    alert("The email action was accepted, but the folder could not refresh. Please check Gmail.");
}

    } catch (error) {
        alert("Unable to perform action: " + error.message);
    }
}

// Archive
document.getElementById("archiveEmailBtn")
    ?.addEventListener("click", () => {
        performEmailAction("archive");
    });

// Report spam
document.getElementById("reportSpamBtn")
    ?.addEventListener("click", () => {
        performEmailAction("spam");
    });

// Delete
document.getElementById("deleteEmailBtn")
    ?.addEventListener("click", () => {
        performEmailAction("delete");
    });
