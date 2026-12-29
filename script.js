/* ==========================================================================
   TaskFlow – Smart Task Manager
   Pure Vanilla JavaScript with LocalStorage persistence & smooth UX
   ========================================================================== */

(() => {
  "use strict";

  const STORAGE_KEY = "taskflow_tasks_v1";
  const FILTER_KEY = "taskflow_active_filter_v1";
  const MAX_TASK_LENGTH = 140;
  const ACTION_COOLDOWN_MS = 220;
  const REMOVE_ANIMATION_MS = 230;
  const TOAST_DURATION_MS = 2800;
  const MAX_VISIBLE_TOASTS = 3;

  // Application State
  let tasks = [];
  let currentFilter = "all";
  let isAddingLocked = false;
  let isClearingCompleted = false;
  const deletingTaskIds = new Set();
  const togglingTaskIds = new Set();
  let lastStatValues = { total: null, completed: null, pending: null };

  // DOM Element References
  const elements = {
    currentDateText: document.getElementById("currentDateText"),
    totalTasksCount: document.getElementById("totalTasksCount"),
    completedTasksCount: document.getElementById("completedTasksCount"),
    pendingTasksCount: document.getElementById("pendingTasksCount"),
    progressPercent: document.getElementById("progressPercent"),
    progressBarTrack: document.getElementById("progressBarTrack"),
    progressBarFill: document.getElementById("progressBarFill"),
    taskInput: document.getElementById("taskInput"),
    addTaskBtn: document.getElementById("addTaskBtn"),
    inputFeedback: document.getElementById("inputFeedback"),
    charCounter: document.getElementById("charCounter"),
    filterButtons: Array.from(document.querySelectorAll(".filter-btn")),
    filterCountAll: document.getElementById("filterCountAll"),
    filterCountActive: document.getElementById("filterCountActive"),
    filterCountCompleted: document.getElementById("filterCountCompleted"),
    clearCompletedBtn: document.getElementById("clearCompletedBtn"),
    taskList: document.getElementById("taskList"),
    emptyState: document.getElementById("emptyState"),
    emptyStateTitle: document.getElementById("emptyStateTitle"),
    emptyStateDesc: document.getElementById("emptyStateDesc"),
    toastContainer: document.getElementById("toastContainer"),
  };

  // =========================================================================
  // Utility Functions
  // =========================================================================

  /**
   * Generates a unique ID for each task.
   */
  function generateTaskId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return `task-${window.crypto.randomUUID()}`;
    }
    return `task-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }

  /**
   * Formats and renders the current date in the header pill.
   */
  function updateCurrentDate() {
    const now = new Date();
    const formattedDate = now.toLocaleDateString(undefined, {
      weekday: "short",
      month: "long",
      day: "numeric",
      year: "numeric",
    });
    elements.currentDateText.textContent = formattedDate;
  }

  /**
   * Formats a task creation timestamp concisely for display.
   */
  function formatTaskTime(isoString) {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) {
      return "Saved locally";
    }
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();
    const timePart = date.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
    if (isToday) {
      return `Added today at ${timePart}`;
    }
    const dayPart = date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
    return `Added ${dayPart}, ${timePart}`;
  }

  /**
   * Creates an inline SVG element from path markup safely.
   */
  function createSvgIcon(viewBox, innerMarkup, strokeWidth = 2) {
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", String(strokeWidth));
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = innerMarkup;
    return svg;
  }

  // =========================================================================
  // LocalStorage Persistence
  // =========================================================================

  /**
   * Saves the current tasks array to LocalStorage using JSON.stringify().
   */
  function saveTasks() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    } catch (error) {
      console.error("Failed to save tasks to LocalStorage:", error);
      showToast("Could not save tasks to browser storage.", "warning");
    }
  }

  /**
   * Loads and validates saved tasks from LocalStorage using JSON.parse().
   */
  function loadTasks() {
    try {
      const rawData = localStorage.getItem(STORAGE_KEY);
      if (!rawData) {
        return [];
      }
      const parsed = JSON.parse(rawData);
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed
        .filter(
          (item) =>
            item &&
            typeof item.id === "string" &&
            typeof item.text === "string" &&
            item.text.trim().length > 0
        )
        .map((item) => ({
          id: item.id,
          text: item.text.trim().slice(0, MAX_TASK_LENGTH),
          completed: Boolean(item.completed),
          createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
        }));
    } catch (error) {
      console.error("Failed to parse saved tasks from LocalStorage:", error);
      return [];
    }
  }

  /**
   * Saves the currently selected filter tab.
   */
  function saveFilter(filterName) {
    try {
      localStorage.setItem(FILTER_KEY, filterName);
    } catch {
      // Ignore storage quota issues for non-critical preference
    }
  }

  /**
   * Restores the previously selected filter tab if valid.
   */
  function loadFilter() {
    try {
      const saved = localStorage.getItem(FILTER_KEY);
      if (saved === "all" || saved === "active" || saved === "completed") {
        return saved;
      }
    } catch {
      // Fall back to default filter
    }
    return "all";
  }

  // =========================================================================
  // Toast Notifications
  // =========================================================================

  /**
   * Displays a crisp temporary toast notification.
   */
  function showToast(message, type = "info") {
    const iconPaths = {
      success: '<path d="M20 6 9 17l-5-5" />',
      delete: '<polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M9 6V4h6v2" />',
      warning: '<path d="M12 9v4" /><path d="M12 17h.01" /><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />',
      info: '<circle cx="12" cy="12" r="9" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />',
    };

    // Limit stacked toasts for a clean UI
    while (elements.toastContainer.children.length >= MAX_VISIBLE_TOASTS) {
      elements.toastContainer.firstElementChild.remove();
    }

    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.setAttribute("role", "status");

    const iconWrap = document.createElement("span");
    iconWrap.className = "toast-icon";
    iconWrap.appendChild(createSvgIcon("0 0 24 24", iconPaths[type] || iconPaths.info, 2.3));

    const textNode = document.createElement("span");
    textNode.textContent = message;

    toast.appendChild(iconWrap);
    toast.appendChild(textNode);
    elements.toastContainer.appendChild(toast);

    window.setTimeout(() => {
      toast.classList.add("is-leaving");
      window.setTimeout(() => {
        toast.remove();
      }, 240);
    }, TOAST_DURATION_MS);
  }

  // =========================================================================
  // Validation & Input Feedback
  // =========================================================================

  function clearInputError() {
    elements.inputFeedback.textContent = "";
    elements.taskInput.classList.remove("is-invalid");
  }

  function showInputError(message) {
    elements.inputFeedback.textContent = message;
    elements.taskInput.classList.remove("is-invalid");
    // Trigger reflow so the shake animation replays reliably
    void elements.taskInput.offsetWidth;
    elements.taskInput.classList.add("is-invalid");
    elements.taskInput.focus();
  }

  function updateCharCounter() {
    const length = elements.taskInput.value.length;
    elements.charCounter.textContent = `${length} / ${MAX_TASK_LENGTH}`;
    elements.charCounter.classList.toggle("is-near-limit", length >= MAX_TASK_LENGTH - 20);
  }

  // =========================================================================
  // Filtering & Statistics
  // =========================================================================

  function getFilteredTasks() {
    if (currentFilter === "active") {
      return tasks.filter((task) => !task.completed);
    }
    if (currentFilter === "completed") {
      return tasks.filter((task) => task.completed);
    }
    return tasks;
  }

  function animateStatValue(element, newValue, key) {
    element.textContent = String(newValue);
    if (lastStatValues[key] !== null && lastStatValues[key] !== newValue) {
      element.classList.remove("is-updated");
      void element.offsetWidth;
      element.classList.add("is-updated");
    }
    lastStatValues[key] = newValue;
  }

  /**
   * Calculates and updates Total, Completed, Pending stats, progress bar,
   * filter badges, and Clear Completed button state.
   */
  function updateStatistics() {
    const total = tasks.length;
    const completed = tasks.reduce((count, task) => (task.completed ? count + 1 : count), 0);
    const pending = total - completed;
    const percent = total === 0 ? 0 : Math.round((completed / total) * 100);

    animateStatValue(elements.totalTasksCount, total, "total");
    animateStatValue(elements.completedTasksCount, completed, "completed");
    animateStatValue(elements.pendingTasksCount, pending, "pending");

    elements.progressPercent.textContent = `${percent}%`;
    elements.progressBarFill.style.width = `${percent}%`;
    elements.progressBarTrack.setAttribute("aria-valuenow", String(percent));

    elements.filterCountAll.textContent = String(total);
    elements.filterCountActive.textContent = String(pending);
    elements.filterCountCompleted.textContent = String(completed);

    elements.clearCompletedBtn.disabled = completed === 0 || isClearingCompleted;
  }

  /**
   * Updates the active filter button visual & ARIA states.
   */
  function updateFilterButtons() {
    elements.filterButtons.forEach((btn) => {
      const isActive = btn.dataset.filter === currentFilter;
      btn.classList.toggle("is-active", isActive);
      btn.setAttribute("aria-selected", String(isActive));
    });
  }

  /**
   * Shows a helpful empty-state message tailored to the active filter.
   */
  function updateEmptyState(visibleCount) {
    if (visibleCount > 0) {
      elements.emptyState.hidden = true;
      return;
    }

    const total = tasks.length;
    elements.emptyState.hidden = false;

    if (total === 0) {
      elements.emptyStateTitle.textContent = "Your workspace is ready";
      elements.emptyStateDesc.textContent =
        "Add your first task above to stay organized, focused, and productive today.";
    } else if (currentFilter === "active") {
      elements.emptyStateTitle.textContent = "All caught up!";
      elements.emptyStateDesc.textContent =
        "You have no active tasks remaining. Great job staying on top of your list.";
    } else if (currentFilter === "completed") {
      elements.emptyStateTitle.textContent = "No completed tasks yet";
      elements.emptyStateDesc.textContent =
        "Check off a task once it is done to see your progress stack up here.";
    } else {
      elements.emptyStateTitle.textContent = "No tasks to show";
      elements.emptyStateDesc.textContent = "Create a new task above to get started.";
    }
  }

  // =========================================================================
  // DOM Rendering
  // =========================================================================

  /**
   * Builds a single accessible task card <li> element.
   */
  function createTaskElement(task) {
    const li = document.createElement("li");
    li.className = task.completed ? "task-item is-completed" : "task-item";
    li.dataset.id = task.id;

    // Checkbox wrapper
    const checkLabel = document.createElement("label");
    checkLabel.className = "task-check-label";
    checkLabel.setAttribute(
      "aria-label",
      task.completed ? `Mark "${task.text}" as active` : `Mark "${task.text}" as completed`
    );

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "task-checkbox";
    checkbox.checked = task.completed;
    checkbox.id = `check-${task.id}`;
    checkbox.addEventListener("change", () => toggleTaskCompletion(task.id));

    const checkboxVisual = document.createElement("span");
    checkboxVisual.className = "task-checkbox-visual";
    checkboxVisual.appendChild(createSvgIcon("0 0 24 24", '<path d="M20 6 9 17l-5-5" />', 3));

    checkLabel.appendChild(checkbox);
    checkLabel.appendChild(checkboxVisual);

    // Task content & metadata
    const body = document.createElement("div");
    body.className = "task-body";

    const textLabel = document.createElement("label");
    textLabel.className = "task-text";
    textLabel.htmlFor = checkbox.id;
    textLabel.textContent = task.text;

    const meta = document.createElement("div");
    meta.className = "task-meta";

    const statusPill = document.createElement("span");
    statusPill.className = task.completed
      ? "task-status-pill is-done"
      : "task-status-pill is-active";
    statusPill.textContent = task.completed ? "Completed" : "Active";

    const timeSpan = document.createElement("span");
    timeSpan.textContent = formatTaskTime(task.createdAt);

    meta.appendChild(statusPill);
    meta.appendChild(timeSpan);
    body.appendChild(textLabel);
    body.appendChild(meta);

    // Delete button
    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "task-delete-btn";
    deleteBtn.setAttribute("aria-label", `Delete task "${task.text}"`);
    deleteBtn.title = "Delete task";
    deleteBtn.appendChild(
      createSvgIcon(
        "0 0 24 24",
        '<polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />',
        2
      )
    );
    deleteBtn.addEventListener("click", () => deleteTask(task.id));

    li.appendChild(checkLabel);
    li.appendChild(body);
    li.appendChild(deleteBtn);

    return li;
  }

  /**
   * Renders the filtered task list and refreshes dashboard stats.
   */
  function renderTasks() {
    const filteredTasks = getFilteredTasks();
    const fragment = document.createDocumentFragment();

    filteredTasks.forEach((task) => {
      fragment.appendChild(createTaskElement(task));
    });

    elements.taskList.replaceChildren(fragment);
    updateEmptyState(filteredTasks.length);
    updateFilterButtons();
    updateStatistics();
  }

  // =========================================================================
  // Core Task Actions
  // =========================================================================

  /**
   * Adds a new task after validation with duplicate-click protection.
   */
  function addTask() {
    if (isAddingLocked) {
      return;
    }

    const rawText = elements.taskInput.value;
    const trimmedText = rawText.trim();

    if (trimmedText.length === 0) {
      showInputError("Please enter a task before adding it.");
      return;
    }

    isAddingLocked = true;
    elements.addTaskBtn.disabled = true;

    const newTask = {
      id: generateTaskId(),
      text: trimmedText.slice(0, MAX_TASK_LENGTH),
      completed: false,
      createdAt: new Date().toISOString(),
    };

    tasks.unshift(newTask);
    saveTasks();

    elements.taskInput.value = "";
    clearInputError();
    updateCharCounter();

    // If viewing Completed filter, switch to All Tasks so the user immediately sees their new task
    if (currentFilter === "completed") {
      currentFilter = "all";
      saveFilter(currentFilter);
    }

    renderTasks();
    elements.taskInput.focus();
    showToast("Task added successfully!", "success");

    window.setTimeout(() => {
      isAddingLocked = false;
      elements.addTaskBtn.disabled = false;
    }, ACTION_COOLDOWN_MS);
  }

  /**
   * Toggles a task's completed state and persists immediately.
   */
  function toggleTaskCompletion(taskId) {
    if (deletingTaskIds.has(taskId) || togglingTaskIds.has(taskId)) {
      return;
    }

    const targetTask = tasks.find((task) => task.id === taskId);
    if (!targetTask) {
      return;
    }

    togglingTaskIds.add(taskId);
    targetTask.completed = !targetTask.completed;
    saveTasks();

    // Re-render smoothly so filters & stats remain perfectly synchronized
    renderTasks();

    if (targetTask.completed) {
      showToast("Task marked as completed.", "success");
    } else {
      showToast("Task moved back to active.", "info");
    }

    window.setTimeout(() => {
      togglingTaskIds.delete(taskId);
    }, 120);
  }

  /**
   * Deletes an individual task with a smooth exit animation and duplicate-click guard.
   */
  function deleteTask(taskId) {
    if (deletingTaskIds.has(taskId)) {
      return;
    }

    const taskExists = tasks.some((task) => task.id === taskId);
    if (!taskExists) {
      return;
    }

    deletingTaskIds.add(taskId);
    const taskElement = elements.taskList.querySelector(`[data-id="${CSS.escape(taskId)}"]`);

    const finalizeRemoval = () => {
      tasks = tasks.filter((task) => task.id !== taskId);
      saveTasks();
      renderTasks();
      deletingTaskIds.delete(taskId);
      showToast("Task deleted.", "delete");
    };

    if (taskElement) {
      taskElement.classList.add("is-removing");
      window.setTimeout(finalizeRemoval, REMOVE_ANIMATION_MS);
    } else {
      finalizeRemoval();
    }
  }

  /**
   * Removes all completed tasks after animating them out.
   */
  function clearCompletedTasks() {
    if (isClearingCompleted) {
      return;
    }

    const completedTasks = tasks.filter((task) => task.completed);
    if (completedTasks.length === 0) {
      return;
    }

    isClearingCompleted = true;
    elements.clearCompletedBtn.disabled = true;

    const completedIds = new Set(completedTasks.map((task) => task.id));
    completedIds.forEach((id) => deletingTaskIds.add(id));

    const domItems = Array.from(elements.taskList.querySelectorAll(".task-item.is-completed"));
    domItems.forEach((item) => item.classList.add("is-removing"));

    const removedCount = completedTasks.length;

    const finalizeClear = () => {
      tasks = tasks.filter((task) => !task.completed);
      saveTasks();
      completedIds.forEach((id) => deletingTaskIds.delete(id));
      isClearingCompleted = false;
      renderTasks();
      const label = removedCount === 1 ? "1 completed task" : `${removedCount} completed tasks`;
      showToast(`Cleared ${label}.`, "delete");
    };

    if (domItems.length > 0) {
      window.setTimeout(finalizeClear, REMOVE_ANIMATION_MS);
    } else {
      finalizeClear();
    }
  }

  /**
   * Updates the active filter and re-renders the list.
   */
  function setFilter(nextFilter) {
    if (nextFilter === currentFilter) {
      return;
    }
    if (nextFilter !== "all" && nextFilter !== "active" && nextFilter !== "completed") {
      return;
    }
    currentFilter = nextFilter;
    saveFilter(currentFilter);
    renderTasks();
  }

  // =========================================================================
  // Event Binding & Initialization
  // =========================================================================

  function bindEvents() {
    // Add task via button click
    elements.addTaskBtn.addEventListener("click", addTask);

    // Add task via Enter key
    elements.taskInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        addTask();
      }
    });

    // Clear validation feedback as the user types & update character counter
    elements.taskInput.addEventListener("input", () => {
      if (elements.inputFeedback.textContent) {
        clearInputError();
      }
      updateCharCounter();
    });

    // Filter button clicks
    elements.filterButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        setFilter(btn.dataset.filter);
      });
    });

    // Clear completed button click
    elements.clearCompletedBtn.addEventListener("click", clearCompletedTasks);
  }

  function init() {
    updateCurrentDate();
    tasks = loadTasks();
    currentFilter = loadFilter();
    updateCharCounter();
    bindEvents();
    renderTasks();

    // Keep the displayed date fresh if the tab stays open past midnight
    window.setInterval(updateCurrentDate, 60000);
  }

  init();
})();
