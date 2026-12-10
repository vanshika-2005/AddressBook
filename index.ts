import * as fs from "node:fs/promises";
import * as readline from "node:readline";

const DATA_FILE = "contacts.json";
const LOG_FILE = "address-book.log";

// Describes the fields saved for each contact.
interface ContactInfo {
  name: string;
  phone: number;
  email: string;
}

// Gives the user a clear message for address book errors.
class AddressBookError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AddressBookError";
  }
}

// Holds one contact and controls how it is displayed.
class Contact implements ContactInfo {
  name: string;
  phone: number;
  email: string;

  constructor(name: string, phone: number, email: string) {
    this.name = name;
    this.phone = phone;
    this.email = email;
  }

  toString(): string {
    return `Name: ${this.name}, Phone: ${this.phone}, Email: ${this.email}`;
  }
}

// Wraps a class method to log when it is called.
function logMethod(target: object, methodName: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(target, methodName);
  if (!descriptor || typeof descriptor.value !== "function") {
    throw new AddressBookError(`Cannot decorate method: ${methodName}`);
  }

  const method = descriptor.value;
  descriptor.value = function (this: unknown, ...args: unknown[]) {
    console.log(`[decorator] ${methodName} called`);
    return Reflect.apply(method, this, args);
  };
  Object.defineProperty(target, methodName, descriptor);
}

// Manages contacts and saves every change to a JSON file.
class AddressBook {
  private contacts: Contact[] = [];
  private filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  // Loads saved contacts when the program starts.
  async load(): Promise<void> {
    try {
      const text = await fs.readFile(this.filePath, "utf8");
      const data: unknown = JSON.parse(text);
      if (!Array.isArray(data) || !data.every(isContactInfo)) {
        throw new AddressBookError("The contacts file has an invalid format.");
      }

      this.contacts = data.map(
        (contact) => new Contact(contact.name, contact.phone, contact.email),
      );
    } catch (error) {
      if (isMissingFile(error)) {
        this.contacts = [];
        return;
      }
      throw error;
    }
  }

  // Adds a contact if its phone number is not already in use.
  async addContact(contact: Contact): Promise<void> {
    if (this.contacts.some((saved) => saved.phone === contact.phone)) {
      throw new AddressBookError("A contact with that phone number already exists.");
    }

    const updated = [...this.contacts, contact];
    await this.save(updated);
    this.contacts = updated;
  }

  // Removes a contact by phone number and reports whether it was found.
  async deleteContact(phone: number): Promise<boolean> {
    const updated = this.contacts.filter((contact) => contact.phone !== phone);
    if (updated.length === this.contacts.length) {
      return false;
    }

    await this.save(updated);
    this.contacts = updated;
    return true;
  }

  // Finds contacts whose names contain the search text.
  searchByName(name: string): Contact[] {
    const searchText = name.toLowerCase();
    return this.contacts.filter((contact) =>
      contact.name.toLowerCase().includes(searchText),
    );
  }

  // Returns a copy so callers cannot change the saved contact list directly.
  listAll(): Contact[] {
    return [...this.contacts];
  }

  // Writes the contact list as readable JSON.
  private async save(contacts: Contact[]): Promise<void> {
    await fs.writeFile(this.filePath, JSON.stringify(contacts, null, 2), "utf8");
  }
}

// Apply the method decorator without a compiler or third-party package.
logMethod(AddressBook.prototype, "addContact");

// Checks that data loaded from JSON has the expected fields.
function isContactInfo(value: unknown): value is ContactInfo {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const contact = value as Record<string, unknown>;
  return (
    typeof contact.name === "string" &&
    typeof contact.phone === "number" &&
    Number.isSafeInteger(contact.phone) &&
    typeof contact.email === "string"
  );
}

// Identifies a missing data file while allowing other file errors to surface.
function isMissingFile(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    error.code === "ENOENT"
  );
}

// Checks the basic email format while allowing digits and common special characters.
function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Appends a timestamped message to the log file.
async function writeLog(message: string): Promise<void> {
  const line = `${new Date().toISOString()} ${message}\n`;
  await fs.appendFile(LOG_FILE, line, "utf8");
}

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

// Asks one question and returns the user's answer.
function ask(question: string): Promise<string> {
  return new Promise((resolve) => rl.question(question, resolve));
}

// Prints the menu and reads the selected option.
async function showMenu(): Promise<string> {
  console.log("\n----- Address Book -----");
  console.log("1. Add Contact");
  console.log("2. View All Contacts");
  console.log("3. Search Contact");
  console.log("4. Delete Contact");
  console.log("5. Exit");
  return (await ask("Choose an option: ")).trim();
}

// Runs the menu until the user chooses to exit.
async function main(): Promise<void> {
  const addressBook = new AddressBook(DATA_FILE);
  await addressBook.load();
  await writeLog("Address book started");

  let running = true;
  while (running) {
    try {
      const choice = await showMenu();

      if (choice === "1") {
        const name = (await ask("Enter name: ")).trim();
        const phoneText = (await ask("Enter phone (numbers only): ")).trim();
        const email = (await ask("Enter email: ")).trim();
        const phone = Number(phoneText);

        if (!name) {
          console.log("Name is required.");
          continue;
        }
        if (!/^\d+$/.test(phoneText) || !Number.isSafeInteger(phone) || phone <= 0) {
          console.log("Phone must be a positive whole number.");
          continue;
        }
        if (!isValidEmail(email)) {
          console.log("Enter a valid email address.");
          continue;
        }

        await addressBook.addContact(new Contact(name, phone, email));
        console.log("Contact added.");
        await writeLog(`Added contact: ${name}`);
      } else if (choice === "2") {
        const contacts = addressBook.listAll();
        if (contacts.length === 0) {
          console.log("Address book is empty.");
        } else {
          contacts.forEach((contact) => console.log(contact.toString()));
        }
      } else if (choice === "3") {
        const name = (await ask("Enter name to search: ")).trim();
        const results = addressBook.searchByName(name);
        if (results.length === 0) {
          console.log("No matching contact found.");
        } else {
          results.forEach((contact) => console.log(contact.toString()));
        }
      } else if (choice === "4") {
        const phoneText = (await ask("Enter phone number to delete: ")).trim();
        const phone = Number(phoneText);
        if (!/^\d+$/.test(phoneText) || !Number.isSafeInteger(phone) || phone <= 0) {
          console.log("Phone must be a positive whole number.");
          continue;
        }

        const deleted = await addressBook.deleteContact(phone);
        console.log(deleted ? "Contact deleted." : "No contact found.");
        if (deleted) {
          await writeLog(`Deleted contact with phone: ${phone}`);
        }
      } else if (choice === "5") {
        running = false;
      } else {
        console.log("Invalid option. Try again.");
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "An unknown error occurred.";
      console.error(`Error: ${message}`);
      await writeLog(`Error: ${message}`);
    }
  }

  console.log("Goodbye!");
  await writeLog("Address book closed");
  rl.close();
}

main().catch((error: unknown) => {
  const message =
    error instanceof Error ? error.message : "An unknown error occurred.";
  console.error(`Could not start address book: ${message}`);
  rl.close();
  process.exitCode = 1;
});
