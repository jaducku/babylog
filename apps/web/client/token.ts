/** Token page: reloading after a token was made must not send the form again and make another. */
history.replaceState(null, "", location.href);
