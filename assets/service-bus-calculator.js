function initServiceBusCostCalculator() {
  const form = document.getElementById("service-bus-cost-calculator");
  if (!form) return;

  const rates = {
    basicOperationsPerMillion: 0.05,
    standardMonthlyBase: 0.013441 * 730,
    premiumMonthlyPerMessagingUnit: 0.9275 * 730,
    premiumGeoReplicationPerGb: 0.09
  };
  const tierInput = form.querySelector("#calc-tier");
  const operationsInput = form.querySelector("#calc-operations");
  const messagingUnitsInput = form.querySelector("#calc-messaging-units");
  const geoTransferInput = form.querySelector("#calc-geo-transfer");
  const operationsField = form.querySelector('[data-calc-field="operations"]');
  const messagingUnitsField = form.querySelector('[data-calc-field="messaging-units"]');
  const geoTransferField = form.querySelector('[data-calc-field="geo-transfer"]');
  const totalOutput = form.querySelector("#calc-total");
  const planName = form.querySelector("#calc-plan-name");
  const breakdown = form.querySelector("#calc-breakdown");
  const resultNote = form.querySelector("#calc-result-note");
  const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

  function nonNegativeValue(input) {
    const value = Number.parseFloat(input.value);
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  function addRow(rows, charge, calculation, cost) {
    rows.push(`<tr><td>${charge}</td><td>${calculation}</td><td>${currency.format(cost)}</td></tr>`);
  }

  function calculateStandardOperations(operations, rows) {
    let cost = 0;
    const firstBand = Math.min(Math.max(operations - 13, 0), 87);
    const secondBand = Math.min(Math.max(operations - 100, 0), 2400);
    const thirdBand = Math.max(operations - 2500, 0);

    if (firstBand > 0) {
      const bandCost = firstBand * 0.80;
      cost += bandCost;
      addRow(rows, "Operations: 13M-100M", `${number.format(firstBand)}M x $0.80`, bandCost);
    }
    if (secondBand > 0) {
      const bandCost = secondBand * 0.50;
      cost += bandCost;
      addRow(rows, "Operations: 100M-2,500M", `${number.format(secondBand)}M x $0.50`, bandCost);
    }
    if (thirdBand > 0) {
      const bandCost = thirdBand * 0.20;
      cost += bandCost;
      addRow(rows, "Operations: over 2,500M", `${number.format(thirdBand)}M x $0.20`, bandCost);
    }
    return cost;
  }

  function updateEstimate() {
    const tier = tierInput.value;
    const operations = nonNegativeValue(operationsInput);
    const messagingUnits = nonNegativeValue(messagingUnitsInput);
    const geoTransfer = nonNegativeValue(geoTransferInput);
    const rows = [];
    let total = 0;

    operationsField.hidden = tier === "premium";
    messagingUnitsField.hidden = tier !== "premium";
    geoTransferField.hidden = tier !== "premium";

    if (tier === "basic") {
      total = operations * rates.basicOperationsPerMillion;
      addRow(rows, "Messaging operations", `${number.format(operations)}M x $0.05`, total);
      planName.textContent = "Basic";
      resultNote.textContent = "Basic has no namespace base charge. Each operation is billed using Azure's operation-metering rules.";
    } else if (tier === "standard") {
      total = rates.standardMonthlyBase;
      addRow(rows, "Namespace base charge", "One namespace x $9.81/month", rates.standardMonthlyBase);
      total += calculateStandardOperations(operations, rows);
      if (operations <= 13) {
        addRow(rows, "Messaging operations", `${number.format(operations)}M of 13M included`, 0);
      }
      planName.textContent = "Standard";
      resultNote.textContent = "The first 13 million Standard operations are included. Brokered connection overages are not included in this estimate.";
    } else {
      const messagingUnitCost = messagingUnits * rates.premiumMonthlyPerMessagingUnit;
      const geoTransferCost = geoTransfer * rates.premiumGeoReplicationPerGb;
      total = messagingUnitCost + geoTransferCost;
      addRow(rows, "Messaging units", `${number.format(messagingUnits)} x $677.08/month`, messagingUnitCost);
      if (geoTransfer > 0) {
        addRow(rows, "Geo-Replication transfer", `${number.format(geoTransfer)} GB x $0.09`, geoTransferCost);
      }
      planName.textContent = "Premium";
      resultNote.textContent = "Premium operations and brokered connections have no separate charge. Geo-Replication uses the Zone 1 transfer rate.";
    }

    totalOutput.value = currency.format(total);
    totalOutput.textContent = currency.format(total);
    breakdown.innerHTML = rows.join("");
  }

  form.addEventListener("input", updateEstimate);
  form.addEventListener("reset", () => window.setTimeout(updateEstimate, 0));
  updateEstimate();
}

initServiceBusCostCalculator();
