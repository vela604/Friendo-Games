# Firebase setup (free Spark plan)
1. console.firebase.google.com par "Create project" (Analytics ki zaroorat nahi).
2. Authentication > Get started > Sign-in method > Anonymous > Enable.
3. Realtime Database > Create database > location chunein (India ke liye Singapore) > "locked mode".
4. Database ke Rules tab mein database.rules.json ka poora content paste karke Publish karein.
5. Project settings > Your apps > Web (</>) > app register karein.
6. Config ki values js/core/firebase-config.js mein paste karein.
   databaseURL na dikhe to Realtime Database page ke upar se copy karein.
7. Server chalayein: python -m http.server 8000, phir http://localhost:8000 kholein.
   "Connected to Firebase" dikhna chahiye.
8. Hosting ke baad: Authentication > Settings > Authorized domains mein apna domain jodein.

Web apiKey public hoti hai; suraksha database rules se aati hai.
