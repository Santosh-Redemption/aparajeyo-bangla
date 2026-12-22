<!DOCTYPE html>
<html lang="en">

<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />

    <!-- For SEO -->
    <!-- Primary SEO -->
    <title>Our Menu – Alfresco</title>
    <meta name="description" content="Browse the full Alfresco menu — signature dishes, pizza, burgers, and more." />
    <meta name="robots" content="index, follow">
    <meta name="author" content="Alfresco" />

    <!-- Canonical -->
    <link rel="canonical" href="http://localhost:3000/DinePro/menu-classic.php" />

    <!-- Open Graph (Social Sharing) -->
    <meta property="og:title" content="Our Menu – Alfresco" />
    <meta property="og:description" content="Browse the full Alfresco menu — signature dishes, pizza, burgers, and more." />
    <meta property="og:image" content="assets/images/preview.jpg" />
    <meta property="og:type" content="website" />

    <!-- Favicon -->
    <link rel="shortcut icon" type="image/png" href="assets/images/favicon.png" />

    <!-- Styles -->
    <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.8/dist/css/bootstrap.min.css" rel="stylesheet" integrity="sha384-sRIl4kxILFvY47J16cr9ZwB07vP4J8+LH7qKQnuqkuIAvNWLzeN8tE5YBujZqJLB" crossorigin="anonymous">
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css">
    <link href="https://unpkg.com/aos@2.3.1/dist/aos.css" rel="stylesheet">
    <link rel="stylesheet" href="./assets/css/style.css?v=1793714992" />
</head>

<body>

    <!-- Navbar -->

    <nav class="navbar navbar-expand-lg fixed-top custom-navbar navbar-theme-light navbar-light">
        <div class="container-fluid">

            <!-- Logo -->
            <a class="navbar-brand" href="index.php">
                <img class="nav-logo" src="./assets/images/logo1.png" alt="Alfresco" />
            </a>

            <button class="navbar-toggler" type="button" data-bs-toggle="collapse" data-bs-target="#navbarSupportedContent" aria-controls="navbarSupportedContent" aria-expanded="false" aria-label="Toggle navigation">
                <span class="navbar-toggler-icon"></span>
            </button>

            <!-- Nav items -->
            <div class="collapse navbar-collapse" id="navbarSupportedContent">
                <ul class="navbar-nav ms-auto mb-2 mb-lg-0">

                    <!-- Home -->
                    <li class="nav-item">
                        <a class="nav-link" href="index.php">Home</a>
                    </li>

                    <li class="nav-item">
                        <a class="nav-link" href="about.php">About</a>
                    </li>

                    <!-- Menu -->
                    <li class="nav-item dropdown">
                        <a class="nav-link dropdown-toggle active" href="#" id="navbarMenuDropdown" role="button" data-bs-toggle="dropdown" aria-expanded="false">
                            Menu
                        </a>
                        <ul class="dropdown-menu" aria-labelledby="navbarMenuDropdown">
                            <li><a class="dropdown-item" href="menu-classic.php">Menu Classic</a></li>
                            <li><a class="dropdown-item" href="menu-showcase.php">Menu Showcase</a></li>
                        </ul>
                    </li>

                    <li class="nav-item">
                        <a class="nav-link" href="reservation.php">Reservation</a>
                    </li>

                    <li class="nav-item">
                        <a class="nav-link" href="outlets.php">Outlets</a>
                    </li>

                    <!-- Pages -->
                    <li class="nav-item dropdown">
                        <a class="nav-link dropdown-toggle" href="#" id="navbarPagesDropdown" role="button" data-bs-toggle="dropdown" aria-expanded="false">
                            Pages
                        </a>
                        <ul class="dropdown-menu" aria-labelledby="navbarPagesDropdown">
                            <li><a class="dropdown-item" href="gallery.php">Gallery</a></li>
                            <li><a class="dropdown-item" href="faq.php">FAQ</a></li>
                            <li><a class="dropdown-item" href="terms-and-conditions.php">Terms & Conditions</a></li>
                            <li><a class="dropdown-item" href="privacy-policy.php">Privacy Policy</a></li>
                        </ul>
                    </li>

                    <li class="nav-item">
                        <a class="nav-link" href="contact.php">Contact</a>
                    </li>

                </ul>
            </div>
            <!-- Nav items end -->

        </div>
    </nav>

    <!-- Navbar End -->

    <!--   Title  -->

    <section class="our-menu sec-pad bg-light">
        <div class="container">
            <div class="row">
                <div class="col-md-10 offset-md-1">
                    <div class="text-center head1 pt-5">
                        <h1 class="page-title" data-aos="fade-up" data-aos-delay="0">Our Menu</h1>
                        <p class="mb-0" data-aos="fade-up" data-aos-delay="100">Explore our full menu, crafted with the finest seasonal ingredients.
                        </p>
                    </div>
                </div>
            </div>
        </div>
    </section>

    <!--   Title  End -->

    <!--   Menu Category Filter  -->
    <div class="menu-filter-bar">
        <div class="container">
            <div class="row justify-content-center g-2 py-3">
                <div class="col-6 col-md-3">
                    <select id="menuCategorySelect" class="form-select">
                        <option value="all">All Categories</option>
                                                    <option value="shawarma">Shawarma</option>
                                                    <option value="oven-baked-pasta">Oven Baked Pasta</option>
                                                    <option value="pan-cooked-pasta">Pan Cooked Pasta</option>
                                                    <option value="pizza">Pizza</option>
                                                    <option value="appetizers">Appetizers</option>
                                                    <option value="appetizer-platter">Appetizer Platter</option>
                                                    <option value="salad">Salad</option>
                                                    <option value="soup">Soup</option>
                                                    <option value="deep-fries">Deep Fries</option>
                                                    <option value="noodles">Noodles</option>
                                                    <option value="rice">Rice</option>
                                                    <option value="vegetable">Vegetable</option>
                                                    <option value="mains">Mains</option>
                                                    <option value="meal-sets">Meal Sets</option>
                                                    <option value="family-friends-platters">Family &amp; Friends Platters</option>
                                                    <option value="desserts">Desserts</option>
                                                    <option value="custom-cakes">Custom Cakes</option>
                                                    <option value="beverages">Beverages</option>
                                            </select>
                </div>
                <div class="col-6 col-md-4">
                    <input type="search" id="menuSearchInput" class="form-control" placeholder="Search dishes by name...">
                </div>
            </div>
            <p id="menuNoResults" class="text-center text-muted d-none pb-3">No dishes match your search.</p>
        </div>
    </div>
    <style>
        .menu-filter-bar{position:sticky;top:0;z-index:20;background:#fff;border-bottom:1px solid #eee;}
        #menuCategorySelect, #menuSearchInput{border-radius:50px;padding:.5rem 1rem;}
    </style>
    <!--   Menu Category Filter End  -->

    <!--   Our Menu  -->

        <section class="our-menu sec-pad" id="cat-shawarma" data-cat="shawarma">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Shawarma</h2>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="chicken shawarma (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Chicken Shawarma (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳230</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="chicken wrap">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Chicken Wrap</h5>
                                                                    <span class="price">৳230</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="beef shawarma (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Beef Shawarma (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳290</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="beef wrap">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Beef Wrap</h5>
                                                                    <span class="price">৳290</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad bg-light" id="cat-oven-baked-pasta" data-cat="oven-baked-pasta">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Oven Baked Pasta</h2>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="pasta basta (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Pasta Basta (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳430</span>
                                                            </div>
                            <p>Chicken, Special Tomato Sauce, Bechamel Sauce, Mozzarella Cheese, Mushroom &amp; Capsicum</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="pasta bbq">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Pasta BBQ</h5>
                                                                    <span class="price">৳450</span>
                                                            </div>
                            <p>BBQ Chicken, Special Tomato Sauce, Bechamel Sauce, Mozzarella Cheese, Mushroom &amp; Capsicum</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="200" data-name="lasagna (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Lasagna (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳680</span>
                                                            </div>
                            <p>Beef Bolognese, Cream Sauce, American Cheese &amp; Mozzarella Cheese</p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="pasta vegetarian">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Pasta Vegetarian</h5>
                                                                    <span class="price">৳380</span>
                                                            </div>
                            <p>Bechamel, Special Tomato Sauce, Mozzarella Cheese, Mushroom, Capsicum, Black Olive &amp; Green Peas</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="pasta alfresco (spicy) (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Pasta Alfresco (Spicy) (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳490</span>
                                                            </div>
                            <p>Beef, Bechamel Sauce, Special Tomato Sauce, Mozzarella Cheese, Mushroom, Capsicum &amp; Green Chili</p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad" id="cat-pan-cooked-pasta" data-cat="pan-cooked-pasta">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Pan Cooked Pasta</h2>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="pasta bolognese (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Pasta Bolognese (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳540</span>
                                                            </div>
                            <p>Beef Bolognese, Cream Sauce, Cheddar Cheese, Marinara Sauce &amp; Black Olive</p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="creamy chicken">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Creamy Chicken</h5>
                                                                    <span class="price">৳470</span>
                                                            </div>
                            <p>Grilled Chicken, Chicken Sausage, Cheddar Cheese, Cream Sauce, Mushroom &amp; Green Peas</p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad bg-light" id="cat-pizza" data-cat="pizza">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Pizza</h2>
                    <p class="text-muted" data-aos="fade-up">Prices shown are for Small / Medium / Large where the item name says so.</p>                </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="pizza margherita">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Pizza Margherita</h5>
                                                                    <span class="price price-variants">
                                        <span class="pv-row pv-labels">
                                                                                            <span>S</span>
                                                                                            <span>M</span>
                                                                                            <span>L</span>
                                                                                    </span>
                                        <span class="pv-row pv-values">
                                                                                            <span>290</span>
                                                                                            <span>410</span>
                                                                                            <span>520</span>
                                                                                    </span>
                                    </span>
                                                            </div>
                            <p>Marinara Sauce, Mozzarella Cheese &amp; Cheddar Cheese</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="grilled chicken pizza">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Grilled Chicken Pizza</h5>
                                                                    <span class="price price-variants">
                                        <span class="pv-row pv-labels">
                                                                                            <span>S</span>
                                                                                            <span>M</span>
                                                                                            <span>L</span>
                                                                                    </span>
                                        <span class="pv-row pv-values">
                                                                                            <span>410</span>
                                                                                            <span>530</span>
                                                                                            <span>660</span>
                                                                                    </span>
                                    </span>
                                                            </div>
                            <p>Grilled Chicken, Marinara Sauce, Mozzarella Cheese, Cheddar Cheese, Onion, Capsicum &amp; Tomato</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="200" data-name="pizza four season (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Pizza Four Season (Chef&#039;s Special)</h5>
                                                                    <span class="price price-variants">
                                        <span class="pv-row pv-labels">
                                                                                            <span>S</span>
                                                                                            <span>M</span>
                                                                                            <span>L</span>
                                                                                    </span>
                                        <span class="pv-row pv-values">
                                                                                            <span>530</span>
                                                                                            <span>710</span>
                                                                                            <span>900</span>
                                                                                    </span>
                                    </span>
                                                            </div>
                            <p>Chicken, Beef Bolognese, Mozzarella Cheese, Cheddar Cheese, Mushroom, Capsicum &amp; Black Olive</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="300" data-name="pizza italiano">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Pizza Italiano</h5>
                                                                    <span class="price price-variants">
                                        <span class="pv-row pv-labels">
                                                                                            <span>S</span>
                                                                                            <span>M</span>
                                                                                            <span>L</span>
                                                                                    </span>
                                        <span class="pv-row pv-values">
                                                                                            <span>510</span>
                                                                                            <span>690</span>
                                                                                            <span>890</span>
                                                                                    </span>
                                    </span>
                                                            </div>
                            <p>Chicken, Chicken Sausage, Special Tomato Sauce, Cheddar Cheese, Mozzarella Cheese, Tomato, Mushroom &amp; Black Olive</p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="pizza mexicano (spicy)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Pizza Mexicano (Spicy)</h5>
                                                                    <span class="price price-variants">
                                        <span class="pv-row pv-labels">
                                                                                            <span>S</span>
                                                                                            <span>M</span>
                                                                                            <span>L</span>
                                                                                    </span>
                                        <span class="pv-row pv-values">
                                                                                            <span>520</span>
                                                                                            <span>700</span>
                                                                                            <span>900</span>
                                                                                    </span>
                                    </span>
                                                            </div>
                            <p>Beef Bolognese, Onion, Mozzarella Cheese, Tomato, Cheddar Cheese &amp; Hot Chili</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="pizza alfresco">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Pizza Alfresco</h5>
                                                                    <span class="price price-variants">
                                        <span class="pv-row pv-labels">
                                                                                            <span>S</span>
                                                                                            <span>M</span>
                                                                                            <span>L</span>
                                                                                    </span>
                                        <span class="pv-row pv-values">
                                                                                            <span>530</span>
                                                                                            <span>710</span>
                                                                                            <span>900</span>
                                                                                    </span>
                                    </span>
                                                            </div>
                            <p>Beef, Chicken, Special Tomato Sauce, Onion, Cheddar Cheese, Mozzarella Cheese, Tomato &amp; Chili</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="200" data-name="pizza delicia (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Pizza Delicia (Chef&#039;s Special)</h5>
                                                                    <span class="price price-variants">
                                        <span class="pv-row pv-labels">
                                                                                            <span>M</span>
                                                                                    </span>
                                        <span class="pv-row pv-values">
                                                                                            <span>750</span>
                                                                                    </span>
                                    </span>
                                                            </div>
                            <p>Chicken/Beef, Chicken Sausage, BBQ Sauce, Mozzarella, Special Tomato Sauce, Cheddar Cheese, Onion, Capsicum, Mushroom &amp; Tomato — only available in Medium</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="300" data-name="extra toppings">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Extra Toppings</h5>
                                                                    <span class="price">৳130</span>
                                                            </div>
                            <p>Add extra toppings to any pizza</p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad" id="cat-appetizers" data-cat="appetizers">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Appetizers</h2>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="french fries">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>French Fries</h5>
                                                                    <span class="price">৳220</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="spring roll 6 pcs">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Spring Roll 6 pcs</h5>
                                                                    <span class="price">৳270</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="200" data-name="wonton 6 pcs">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Wonton 6 pcs</h5>
                                                                    <span class="price">৳270</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="buffalo wings 8 pcs">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Buffalo Wings 8 pcs</h5>
                                                                    <span class="price">৳360</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="meatzarella sticks 5 pcs (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Meatzarella Sticks 5 pcs (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳380</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad bg-light" id="cat-appetizer-platter" data-cat="appetizer-platter">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Appetizer Platter</h2>
                    <p class="text-muted" data-aos="fade-up">A sharing platter of Meatzarella Sticks, Spring Roll &amp; French Fries.</p>                </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="appetizer platter">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Appetizer Platter</h5>
                                                                    <span class="price price-variants">
                                        <span class="pv-row pv-labels">
                                                                                            <span>Serves 1-2</span>
                                                                                            <span>Serves 1-3</span>
                                                                                    </span>
                                        <span class="pv-row pv-values">
                                                                                            <span>390</span>
                                                                                            <span>580</span>
                                                                                    </span>
                                    </span>
                                                            </div>
                            <p>Meatzarella Sticks, Spring Roll &amp; French Fries</p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad" id="cat-salad" data-cat="salad">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Salad</h2>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="grilled chicken salad">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Grilled Chicken Salad</h5>
                                                                    <span class="price">৳460</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="cashew nut salad (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Cashew Nut Salad (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳490</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad bg-light" id="cat-soup" data-cat="soup">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Soup</h2>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="thai soup thick (chicken/ prawn)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Thai Soup Thick (Chicken/ Prawn)</h5>
                                                                    <span class="price">৳220</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="thai hot pot clear soup (spicy)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Thai Hot Pot Clear Soup (Spicy)</h5>
                                                                    <span class="price">৳220</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="chicken corn soup">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Chicken Corn Soup</h5>
                                                                    <span class="price">৳210</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad" id="cat-deep-fries" data-cat="deep-fries">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Deep Fries</h2>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="thai fried chicken 3 pcs">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Thai Fried Chicken 3 pcs</h5>
                                                                    <span class="price">৳360</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="alfresco fried chicken 3 pcs">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Alfresco Fried Chicken 3 pcs</h5>
                                                                    <span class="price">৳370</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="fish &amp; chips">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Fish &amp; Chips</h5>
                                                                    <span class="price">৳540</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad bg-light" id="cat-noodles" data-cat="noodles">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Noodles</h2>
                    <p class="text-muted" data-aos="fade-up">Portions serve 1-2 people unless noted.</p>                </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="american chop suey">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>American Chop Suey</h5>
                                                                    <span class="price">৳390</span>
                                                            </div>
                            <p>1:1 serving</p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="alfresco chow mein (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Alfresco Chow Mein (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳440</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad" id="cat-rice" data-cat="rice">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Rice</h2>
                    <p class="text-muted" data-aos="fade-up">Portions serve 1-2 people unless noted.</p>                </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="egg fried rice">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Egg Fried Rice</h5>
                                                                    <span class="price">৳380</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="vegetable fried rice">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Vegetable Fried Rice</h5>
                                                                    <span class="price">৳380</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="alfresco mixed fried rice">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Alfresco Mixed Fried Rice</h5>
                                                                    <span class="price">৳480</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad bg-light" id="cat-vegetable" data-cat="vegetable">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Vegetable</h2>
                    <p class="text-muted" data-aos="fade-up">Portions serve 1-2 people unless noted.</p>                </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="thai mixed vegetable">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Thai Mixed Vegetable</h5>
                                                                    <span class="price">৳270</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="chinese mixed vegetable">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Chinese Mixed Vegetable</h5>
                                                                    <span class="price">৳270</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad" id="cat-mains" data-cat="mains">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Mains</h2>
                    <p class="text-muted" data-aos="fade-up">Portions serve 1-2 people unless noted.</p>                </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="chicken chili onion">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Chicken Chili Onion</h5>
                                                                    <span class="price">৳340</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="thai basil chicken (spicy) (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Thai Basil Chicken (Spicy) (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳370</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="200" data-name="chicken with curry sauce (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Chicken with Curry Sauce (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳380</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="sizzling chicken">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Sizzling Chicken</h5>
                                                                    <span class="price">৳390</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="sizzling beef">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Sizzling Beef</h5>
                                                                    <span class="price">৳490</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="200" data-name="beef chili onion (spicy) (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Beef Chili Onion (Spicy) (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳480</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad bg-light" id="cat-meal-sets" data-cat="meal-sets">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Meal Sets</h2>
                    <p class="text-muted" data-aos="fade-up">Complete single-serve meal combos.</p>                </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="shawarmwah!">
                                                    <img src="assets/uploads/menu/menu-shawarmwah.jpg" onerror="this.onerror=null;this.src='assets/images/menu-shawarmwah.jpg'" alt="Shawarmwah!">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Shawarmwah!</h5>
                                                                    <span class="price">৳390</span>
                                                            </div>
                            <p>Chicken Shawarma, Thai Fried Chicken &amp; French Fries</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="golden duo meal!">
                                                    <img src="assets/uploads/menu/menu-golden-duo-meal.jpg" onerror="this.onerror=null;this.src='assets/images/menu-golden-duo-meal.jpg'" alt="Golden Duo Meal!">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Golden Duo Meal!</h5>
                                                                    <span class="price">৳410</span>
                                                            </div>
                            <p>Vegetable Fried Rice, Thai Fried Chicken &amp; Chicken with Curry Sauce</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="200" data-name="taste of thai (chef&#039;s special)">
                                                    <img src="assets/uploads/menu/menu-taste-of-thai.jpg" onerror="this.onerror=null;this.src='assets/images/menu-taste-of-thai.jpg'" alt="Taste of Thai (Chef&#039;s Special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Taste of Thai (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳480</span>
                                                            </div>
                            <p>Thai Soup, Vegetable Fried Rice, Thai Basil Chicken, Cucumber Salad &amp; Lemonade/Iced Tea</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="300" data-name="dory-cious!">
                                                    <img src="assets/uploads/menu/menu-dory-cious.jpg" onerror="this.onerror=null;this.src='assets/images/menu-dory-cious.jpg'" alt="Dory-cious!">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Dory-cious!</h5>
                                                                    <span class="price">৳520</span>
                                                            </div>
                            <p>Vegetable Fried Rice, Grilled Dory with Lemon Butter Sauce &amp; Thai Mixed Vegetables</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="400" data-name="braised meal! (chef&#039;s special)">
                                                    <img src="assets/uploads/menu/menu-braised-meal.jpg" onerror="this.onerror=null;this.src='assets/images/menu-braised-meal.jpg'" alt="Braised Meal! (Chef&#039;s Special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Braised Meal! (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳580</span>
                                                            </div>
                            <p>Vegetable Fried Rice, Thai Fried Chicken &amp; Braised Beef</p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="rib reverie!">
                                                    <img src="assets/uploads/menu/menu-rib-reverie.jpg" onerror="this.onerror=null;this.src='assets/images/menu-rib-reverie.jpg'" alt="Rib Reverie!">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Rib Reverie!</h5>
                                                                    <span class="price">৳760</span>
                                                            </div>
                            <p>Vegetable Fried Rice, Braised Beef Short Rib&#039;s &amp; Cucumber Salad</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="add-on: egg/vegetable fried rice">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Add-On: Egg/Vegetable Fried Rice</h5>
                                                                    <span class="price">৳180</span>
                                                            </div>
                            <p>Add to any set meal</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="200" data-name="add-on: thai soup thick">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Add-On: Thai Soup Thick</h5>
                                                                    <span class="price">৳200</span>
                                                            </div>
                            <p>Add to any set meal</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="300" data-name="add-on: fried wonton 4 pcs">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Add-On: Fried Wonton 4 pcs</h5>
                                                                    <span class="price">৳180</span>
                                                            </div>
                            <p>Add to any set meal</p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad" id="cat-family-friends-platters" data-cat="family-friends-platters">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Family &amp; Friends Platters</h2>
                    <p class="text-muted" data-aos="fade-up">Sharing platters for a couple or a family.</p>                </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="fnf platter 1">
                                                    <img src="assets/uploads/menu/menu-fnf-platter1.jpg" onerror="this.onerror=null;this.src='assets/images/menu-fnf-platter1.jpg'" alt="FNF Platter 1">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>FNF Platter 1</h5>
                                                                    <span class="price price-variants">
                                        <span class="pv-row pv-labels">
                                                                                            <span>2 Person</span>
                                                                                            <span>3 Person</span>
                                                                                    </span>
                                        <span class="pv-row pv-values">
                                                                                            <span>800</span>
                                                                                            <span>1,200</span>
                                                                                    </span>
                                    </span>
                                                            </div>
                            <p>Egg Fried Rice, Thai Basil Chicken &amp; Alfresco Fried Chicken</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="fnf platter 2 (chef&#039;s special)">
                                                    <img src="assets/uploads/menu/menu-fnf-platter2.jpg" onerror="this.onerror=null;this.src='assets/images/menu-fnf-platter2.jpg'" alt="FNF Platter 2 (Chef&#039;s Special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>FNF Platter 2 (Chef&#039;s Special)</h5>
                                                                    <span class="price price-variants">
                                        <span class="pv-row pv-labels">
                                                                                            <span>2 Person</span>
                                                                                            <span>3 Person</span>
                                                                                    </span>
                                        <span class="pv-row pv-values">
                                                                                            <span>1,100</span>
                                                                                            <span>1,650</span>
                                                                                    </span>
                                    </span>
                                                            </div>
                            <p>Vegetable Fried Rice, Chicken with Curry Sauce &amp; Chinese Braised Beef</p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="add-on: thai mixed vegetable">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Add-On: Thai Mixed Vegetable</h5>
                                                                    <span class="price price-variants">
                                        <span class="pv-row pv-labels">
                                                                                            <span>Serves 1-2</span>
                                                                                            <span>Serves 1-3</span>
                                                                                    </span>
                                        <span class="pv-row pv-values">
                                                                                            <span>190</span>
                                                                                            <span>270</span>
                                                                                    </span>
                                    </span>
                                                            </div>
                            <p>Add to any Family &amp; Friends platter</p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad bg-light" id="cat-desserts" data-cat="desserts">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Desserts</h2>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="nut brownie with ice cream">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Nut Brownie with Ice Cream</h5>
                                                                    <span class="price">৳240</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="chocolate mousse cake">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Chocolate Mousse Cake</h5>
                                                                    <span class="price">৳240</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="200" data-name="tiramisu (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Tiramisu (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳260</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="300" data-name="molten chocolate delight (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Molten Chocolate Delight (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳260</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="400" data-name="blueberry cheesecake">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Blueberry Cheesecake</h5>
                                                                    <span class="price">৳280</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="strawberry cheesecake">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Strawberry Cheesecake</h5>
                                                                    <span class="price">৳280</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="red velvet supreme cake">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Red Velvet Supreme Cake</h5>
                                                                    <span class="price">৳280</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="200" data-name="double layer cheesecake (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Double Layer Cheesecake (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳320</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="300" data-name="oreo cheesecake">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Oreo Cheesecake</h5>
                                                                    <span class="price">৳320</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="400" data-name="biscoff cheesecake (chef&#039;s special)">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Biscoff Cheesecake (Chef&#039;s Special)</h5>
                                                                    <span class="price">৳390</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad" id="cat-custom-cakes" data-cat="custom-cakes">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Custom Cakes</h2>
                    <p class="text-muted" data-aos="fade-up">Priced per KG. Fully customizable full cakes for any occasion, available in all sizes and designs.</p>                </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="tiramisu t1">
                                                    <img src="assets/uploads/menu/menu-tiramisu-t1.jpg" onerror="this.onerror=null;this.src='assets/images/menu-tiramisu-t1.jpg'" alt="Tiramisu T1">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Tiramisu T1</h5>
                                                                    <span class="price">৳1,950</span>
                                                            </div>
                            <p>Priced per KG</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="tiramisu t2">
                                                    <img src="assets/uploads/menu/menu-tiramisu-t2.jpg" onerror="this.onerror=null;this.src='assets/images/menu-tiramisu-t2.jpg'" alt="Tiramisu T2">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Tiramisu T2</h5>
                                                                    <span class="price">৳1,950</span>
                                                            </div>
                            <p>Priced per KG</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="200" data-name="double layer cheesecake">
                                                    <img src="assets/uploads/menu/menu-double-layer-cheesecake.jpg" onerror="this.onerror=null;this.src='assets/images/menu-double-layer-cheesecake.jpg'" alt="Double Layer Cheesecake">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Double Layer Cheesecake</h5>
                                                                    <span class="price">৳2,200</span>
                                                            </div>
                            <p>Priced per KG</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="300" data-name="oreo cheesecake">
                                                    <img src="assets/uploads/menu/menu-oreo-cheesecake.jpg" onerror="this.onerror=null;this.src='assets/images/menu-oreo-cheesecake.jpg'" alt="Oreo Cheesecake">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Oreo Cheesecake</h5>
                                                                    <span class="price">৳2,400</span>
                                                            </div>
                            <p>Priced per KG</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="400" data-name="blueberry cheesecake">
                                                    <img src="assets/uploads/menu/menu-blueberry-cheesecake.jpg" onerror="this.onerror=null;this.src='assets/images/menu-blueberry-cheesecake.jpg'" alt="Blueberry Cheesecake">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Blueberry Cheesecake</h5>
                                                                    <span class="price">৳2,200</span>
                                                            </div>
                            <p>Priced per KG</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="500" data-name="biscoff cheesecake">
                                                    <img src="assets/uploads/menu/menu-biscoff-cheesecake.jpg" onerror="this.onerror=null;this.src='assets/images/menu-biscoff-cheesecake.jpg'" alt="Biscoff Cheesecake">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Biscoff Cheesecake</h5>
                                                                    <span class="price">৳3,500</span>
                                                            </div>
                            <p>Priced per KG</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="600" data-name="molten chocolate">
                                                    <img src="assets/uploads/menu/menu-molten-chocolate.jpg" onerror="this.onerror=null;this.src='assets/images/menu-molten-chocolate.jpg'" alt="Molten Chocolate">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Molten Chocolate</h5>
                                                                    <span class="price">৳1,850</span>
                                                            </div>
                            <p>Priced per KG</p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="vanilla cake">
                                                    <img src="assets/uploads/menu/menu-vanilla-cake.jpg" onerror="this.onerror=null;this.src='assets/images/menu-vanilla-cake.jpg'" alt="Vanilla Cake">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Vanilla Cake</h5>
                                                                    <span class="price">৳1,650</span>
                                                            </div>
                            <p>Priced per KG</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="chocolate mousse">
                                                    <img src="assets/uploads/menu/menu-chocolate-mousse.jpg" onerror="this.onerror=null;this.src='assets/images/menu-chocolate-mousse.jpg'" alt="Chocolate Mousse">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Chocolate Mousse</h5>
                                                                    <span class="price">৳1,750</span>
                                                            </div>
                            <p>Priced per KG</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="200" data-name="black forest">
                                                    <img src="assets/uploads/menu/menu-black-forest.jpg" onerror="this.onerror=null;this.src='assets/images/menu-black-forest.jpg'" alt="Black Forest">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Black Forest</h5>
                                                                    <span class="price">৳1,750</span>
                                                            </div>
                            <p>Priced per KG</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="300" data-name="red velvet rv1">
                                                    <img src="assets/uploads/menu/menu-red-velvet-rv1.jpg" onerror="this.onerror=null;this.src='assets/images/menu-red-velvet-rv1.jpg'" alt="Red Velvet RV1">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Red Velvet RV1</h5>
                                                                    <span class="price">৳1,900</span>
                                                            </div>
                            <p>Priced per KG</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="400" data-name="red velvet rv2">
                                                    <img src="assets/uploads/menu/menu-red-velvet-rv2.jpg" onerror="this.onerror=null;this.src='assets/images/menu-red-velvet-rv2.jpg'" alt="Red Velvet RV2">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Red Velvet RV2</h5>
                                                                    <span class="price">৳1,900</span>
                                                            </div>
                            <p>Priced per KG</p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="500" data-name="red velvet rv3">
                                                    <img src="assets/uploads/menu/menu-red-velvet-rv3.jpg" onerror="this.onerror=null;this.src='assets/images/menu-red-velvet-rv3.jpg'" alt="Red Velvet RV3">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Red Velvet RV3</h5>
                                                                    <span class="price">৳1,900</span>
                                                            </div>
                            <p>Priced per KG</p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
        <section class="our-menu sec-pad bg-light" id="cat-beverages" data-cat="beverages">
        <div class="container">
            <div class="row">
                <div class="col-md-12 mb-4">
                    <h2 class="font-heading" data-aos="fade-up">Beverages</h2>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="iced tea">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Iced Tea</h5>
                                                                    <span class="price">৳160</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="lemonade">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Lemonade</h5>
                                                                    <span class="price">৳160</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="200" data-name="sprinkle lemonade">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Sprinkle Lemonade</h5>
                                                                    <span class="price">৳180</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="300" data-name="fresh papaya juice">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Fresh Papaya Juice</h5>
                                                                    <span class="price">৳180</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="400" data-name="fresh pineapple juice">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Fresh Pineapple Juice</h5>
                                                                    <span class="price">৳180</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="500" data-name="cold coffee">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Cold Coffee</h5>
                                                                    <span class="price">৳220</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="600" data-name="blue ocean mocktail">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Blue Ocean Mocktail</h5>
                                                                    <span class="price">৳260</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="700" data-name="virgin mojito mocktail">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Virgin Mojito Mocktail</h5>
                                                                    <span class="price">৳240</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                                <div class="col-md-6">
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="0" data-name="orange mojito mocktail">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Orange Mojito Mocktail</h5>
                                                                    <span class="price">৳260</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="100" data-name="dreamy vanilla milkshake">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Dreamy Vanilla Milkshake</h5>
                                                                    <span class="price">৳260</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="200" data-name="red velvet shake milkshake">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Red Velvet Shake Milkshake</h5>
                                                                    <span class="price">৳320</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="300" data-name="nut brownie shake">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Nut Brownie Shake</h5>
                                                                    <span class="price">৳290</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="400" data-name="molten chocolate shake">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Molten Chocolate Shake</h5>
                                                                    <span class="price">৳320</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="500" data-name="oreo cheesecake shake">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Oreo Cheesecake Shake</h5>
                                                                    <span class="price">৳330</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="600" data-name="hot coffee">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Hot Coffee</h5>
                                                                    <span class="price">৳180</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                        <div class="menu-item-one" data-aos="fade-up" data-aos-delay="700" data-name="hot chocolate">
                                                <div class="content-wrap">
                            <div class="title-wrap">
                                <h5>Hot Chocolate</h5>
                                                                    <span class="price">৳250</span>
                                                            </div>
                            <p></p>
                        </div>
                    </div>
                                    </div>
                            </div>
        </div>
    </section>
    
    
    <script>
    (function () {
        var catSelect  = document.getElementById('menuCategorySelect');
        var sections   = document.querySelectorAll('[data-cat]');
        var searchBox  = document.getElementById('menuSearchInput');
        var noResults  = document.getElementById('menuNoResults');

        // AOS only reveals [data-aos] elements once they scroll into view.
        // A section that was hidden by the filter may never have scrolled
        // into view, so force it to its final "revealed" state immediately
        // instead of waiting on AOS's own scroll detection (which is what
        // made filtered categories look slow / stuck invisible).
        function snapVisible(el) {
            el.classList.add('aos-animate');
            el.style.transition = 'none';
            el.style.opacity = '1';
            el.style.transform = 'none';
        }
        function forceReveal(el) {
            if (el.hasAttribute('data-aos')) snapVisible(el);
            el.querySelectorAll('[data-aos]').forEach(snapVisible);
        }

        function applyFilters() {
            var activeFilter = catSelect ? catSelect.value : 'all';
            var q = (searchBox.value || '').trim().toLowerCase();
            var anyVisible = false;

            sections.forEach(function (sec) {
                var secCat = sec.getAttribute('data-cat');
                var catMatches = (activeFilter === 'all' || secCat === activeFilter);
                var items = sec.querySelectorAll('.menu-item-one');
                var sectionHasMatch = false;

                items.forEach(function (item) {
                    var name = item.getAttribute('data-name') || '';
                    var textMatches = !q || name.indexOf(q) !== -1;
                    var show = catMatches && textMatches;
                    item.style.display = show ? '' : 'none';
                    if (show) sectionHasMatch = true;
                });

                sec.style.display = sectionHasMatch ? '' : 'none';
                if (sectionHasMatch) {
                    anyVisible = true;
                    forceReveal(sec);
                }
            });

            noResults.classList.toggle('d-none', anyVisible);
        }

        if (catSelect) {
            catSelect.addEventListener('change', applyFilters);
        }
        if (searchBox) {
            searchBox.addEventListener('input', applyFilters);
        }
    })();
    </script>

    <footer class="footer-one">
        <div class="container">
            <div class="row">

                <div class="col-lg-3">
                    <h5 class="mb-4 text-primary">Quick Links</h5>
                    <ul class="footer-links">
                        <li><a href="index.php" class="btn-link">Home</a></li>
                        <li><a href="about.php" class="btn-link">About</a></li>
                        <li><a href="menu-classic.php" class="btn-link">Menu Classic</a></li>
                        <li><a href="menu-showcase.php" class="btn-link">Menu Showcase</a></li>
                        <li><a href="reservation.php" class="btn-link">Reservation</a></li>
                        <li><a href="outlets.php" class="btn-link">Outlets</a></li>
                        <li><a href="gallery.php" class="btn-link">Gallery</a></li>
                        <li><a href="contact.php" class="btn-link">Contact</a></li>
                    </ul>
                </div>

                <div class="col-lg-3">
                   
                </div>

                <div class="col-lg-3">
                    <h5 class="mb-4 text-primary">Opening Hours</h5>
                    <ul class="timing-list">
                                                <li>Monday<span>12:00PM - 10:30PM</span></li>
                                                <li>Tuesday<span>12:00PM - 10:30PM</span></li>
                                                <li>Wednesday<span>12:00PM - 10:30PM</span></li>
                                                <li>Thursday<span>12:00PM - 10:30PM</span></li>
                                                <li>Saturday<span>12:00PM - 10:30PM</span></li>
                                                <li>Sunday<span>12:00PM - 10:30PM</span></li>
                                                <li>Friday<span>2:00PM - 11:00PM</span></li>
                                            </ul>
                </div>

                <div class="col-lg-3">
                    <h5 class="mb-4 text-primary">Find Us</h5>
                    <p class="text-white-50">K566/C, Khilgaon, Taltola, Dhaka-1219</p>
                    <p class="text-white-50">
                        Email: info@alfresco.com<br>
                        Phone: 01335100526                    </p>
                    <div class="social-links mt-3">
                        <a href="https://www.facebook.com/Alfrescorooftop" class="btn btn-outline-light btn-sm me-2"><i class="bi bi-facebook"></i></a>
                        <a href="https://www.instagram.com/alfresco_official" class="btn btn-outline-light btn-sm me-2"><i class="bi bi-instagram"></i></a>
                        <!-- TikTok: hardcoded here on purpose (no tiktok_url column in `settings`,
                             and we're not touching the database for this) -- update the URL below
                             directly whenever the real TikTok handle changes. -->
                        <a href="https://www.tiktok.com/@alfresco_official_" target="_blank" rel="noopener" class="btn btn-outline-light btn-sm"><i class="bi bi-tiktok"></i></a>
                    </div>
                </div>

            </div>

            <hr class="mt-5 mb-4 border-secondary">

            <div class="row copyright">
                <div class="col-md-6 text-md-start">
                    <p class="mb-0">2026 Alfresco. All rights reserved.</p>
                </div>
                <div class="col-md-6 d-flex justify-content-md-end mt-3 mt-md-0">
                    <a href="terms-and-conditions.php" class="btn-link">Terms & Conditions</a>
                    <span class="pipe-separator">|</span>
                    <a href="privacy-policy.php" class="btn-link">Privacy Policy</a>
                </div>
            </div>
    </footer>

    <!-- Footer End -->

    <script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.8/dist/js/bootstrap.bundle.min.js" integrity="sha384-FKyoEForCGlyvwx9Hj09JcYn3nv7wiPVlz7YYwJrWVcXK/BmnVDxM+D2scQbITxI" crossorigin="anonymous"></script>
    <script src="https://unpkg.com/aos@2.3.1/dist/aos.js"></script>
    <script src="assets/js/app.js"></script>
</body>

</html>
